// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";

/**
 * @title UnderbookGuard
 * @notice Non-custodial, privacy-preserving bilateral SLA timestamp notary for confidential
 *         cross-chain limit orders (BNB Chain v1; standard EVM portable to Arbitrum / Robinhood Chain).
 * @dev    - Stores ONLY blinded `bytes32` commitments and SLA timestamps — zero asset IDs,
 *           prices, sides, sizes, or external order IDs ever appear in calldata or logs.
 *         - Storage is keyed by `recordId = keccak256(abi.encode(trader, orderCommitment))` to
 *           eliminate mempool commitment front-running / DoS attacks.
 *         - Supports both direct wallet transactions and EIP-712 gasless relayer execution
 *           (`*WithSig`) using OpenZeppelin `EIP712`, `ECDSA`, and `Nonces`.
 *         - Zero ETH/ERC-20 custody, zero external calls, zero admin/pause backdoors.
 */
contract UnderbookGuard is EIP712, Nonces {
    bytes32 public constant COMMITMENT_DOMAIN = keccak256("UNDERBOOK_SLA_V1");

    bytes32 public constant REGISTER_TYPEHASH = keccak256(
        "RegisterOrderSLA(address trader,bytes32 orderCommitment,bytes32 tdxCreationRoot,uint32 slaWindowSec,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant SETTLE_TYPEHASH = keccak256(
        "ConfirmSettlement(address trader,bytes32 orderCommitment,bytes32 settlementProofDigest,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant CANCEL_TYPEHASH = keccak256(
        "CancelOrderSLA(address trader,bytes32 orderCommitment,bytes32 cancelDigest,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant BREACH_TYPEHASH = keccak256(
        "TriggerSlaBreach(address trader,bytes32 orderCommitment,bytes32 breachEvidenceDigest,uint256 nonce,uint256 deadline)"
    );

    uint32 public immutable MIN_SLA_WINDOW;
    uint32 public immutable MAX_SLA_WINDOW;

    enum OrderStatus {
        NONE,
        ACTIVE,
        SETTLED,
        BREACHED,
        CANCELLED
    }

    // Tightly packed into exactly 4 storage slots (128 bytes) per SLA record.
    struct OrderSLA {
        address trader;           // 20B ─┐
        uint64 createdAt;         //  8B  ├─ Slot 0 (32B)
        uint32 slaWindowSec;      //  4B ─┘
        uint64 slaDeadline;       //  8B ─┐
        uint64 resolvedAt;        //  8B  ├─ Slot 1 (17B)
        OrderStatus status;       //  1B ─┘
        bytes32 tdxCreationRoot;  // 32B ── Slot 2 (Intel TDX Witness Log checkpoint root at commit)
        bytes32 resolutionDigest; // 32B ── Slot 3 (settlement, cancel, or breach TDX evidence digest)
    }

    mapping(bytes32 recordId => OrderSLA) private _orders;
    mapping(address trader => bytes32[]) private _traderCommitments;
    uint256 public totalCommitments;

    error ZeroTrader();
    error ZeroCommitment();
    error ZeroDigest();
    error InvalidWindowConfig(uint32 minAllowed, uint32 maxAllowed);
    error InvalidSlaWindow(uint32 provided, uint32 minAllowed, uint32 maxAllowed);
    error CommitmentAlreadyExists(address trader, bytes32 orderCommitment);
    error OrderNotFound(address trader, bytes32 orderCommitment);
    error InvalidOrderStatus(OrderStatus current, OrderStatus expected);
    error SlaNotExpired(uint64 currentTime, uint64 deadline);
    error SignatureExpired(uint256 currentTime, uint256 deadline);
    error InvalidSignature();

    event OrderSLARegistered(
        bytes32 indexed recordId,
        bytes32 indexed orderCommitment,
        address indexed trader,
        bytes32 tdxCreationRoot,
        uint64 slaDeadline
    );
    event OrderSettled(
        bytes32 indexed recordId,
        bytes32 indexed orderCommitment,
        address indexed trader,
        bytes32 settlementProofDigest,
        uint64 resolvedAt
    );
    event OrderCancelled(
        bytes32 indexed recordId,
        bytes32 indexed orderCommitment,
        address indexed trader,
        bytes32 cancelDigest,
        uint64 resolvedAt
    );
    event SlaBreachRecorded(
        bytes32 indexed recordId,
        bytes32 indexed orderCommitment,
        address indexed trader,
        bytes32 breachEvidenceDigest,
        uint64 breachedAt
    );

    /**
     * @param minSlaWindow Minimum allowed SLA window in seconds (e.g., 30s on BSC Testnet, 900s on Mainnet).
     * @param maxSlaWindow Maximum allowed SLA window in seconds (e.g., 30 days = 2_592_000s).
     */
    constructor(uint32 minSlaWindow, uint32 maxSlaWindow) EIP712("UnderbookGuard", "1") {
        if (minSlaWindow == 0 || maxSlaWindow < minSlaWindow) {
            revert InvalidWindowConfig(minSlaWindow, maxSlaWindow);
        }
        MIN_SLA_WINDOW = minSlaWindow;
        MAX_SLA_WINDOW = maxSlaWindow;
    }

    // -------------------------------------------------------------------------
    // Direct Wallet Entrypoints
    // -------------------------------------------------------------------------

    function registerOrderSLA(
        bytes32 orderCommitment,
        bytes32 tdxCreationRoot,
        uint32 slaWindowSec
    ) external returns (bytes32 recordId) {
        return _registerOrderSLA(msg.sender, orderCommitment, tdxCreationRoot, slaWindowSec);
    }

    function confirmSettlement(bytes32 orderCommitment, bytes32 settlementProofDigest) external {
        _confirmSettlement(msg.sender, orderCommitment, settlementProofDigest);
    }

    function cancelOrderSLA(bytes32 orderCommitment, bytes32 cancelDigest) external {
        _cancelOrderSLA(msg.sender, orderCommitment, cancelDigest);
    }

    function triggerSlaBreach(bytes32 orderCommitment, bytes32 breachEvidenceDigest) external {
        _triggerSlaBreach(msg.sender, orderCommitment, breachEvidenceDigest);
    }

    // -------------------------------------------------------------------------
    // EIP-712 Gasless / Sandbox Relayer Entrypoints (*WithSig)
    // -------------------------------------------------------------------------

    function registerOrderSLAWithSig(
        address trader,
        bytes32 orderCommitment,
        bytes32 tdxCreationRoot,
        uint32 slaWindowSec,
        uint256 sigDeadline,
        bytes calldata signature
    ) external returns (bytes32 recordId) {
        uint256 nonce = _useNonce(trader);
        bytes32 structHash = keccak256(
            abi.encode(
                REGISTER_TYPEHASH,
                trader,
                orderCommitment,
                tdxCreationRoot,
                slaWindowSec,
                nonce,
                sigDeadline
            )
        );
        _verifySigner(trader, sigDeadline, structHash, signature);
        return _registerOrderSLA(trader, orderCommitment, tdxCreationRoot, slaWindowSec);
    }

    function confirmSettlementWithSig(
        address trader,
        bytes32 orderCommitment,
        bytes32 settlementProofDigest,
        uint256 sigDeadline,
        bytes calldata signature
    ) external {
        _verifySigner(
            trader,
            sigDeadline,
            keccak256(
                abi.encode(
                    SETTLE_TYPEHASH,
                    trader,
                    orderCommitment,
                    settlementProofDigest,
                    _useNonce(trader),
                    sigDeadline
                )
            ),
            signature
        );
        _confirmSettlement(trader, orderCommitment, settlementProofDigest);
    }

    function cancelOrderSLAWithSig(
        address trader,
        bytes32 orderCommitment,
        bytes32 cancelDigest,
        uint256 sigDeadline,
        bytes calldata signature
    ) external {
        _verifySigner(
            trader,
            sigDeadline,
            keccak256(
                abi.encode(
                    CANCEL_TYPEHASH,
                    trader,
                    orderCommitment,
                    cancelDigest,
                    _useNonce(trader),
                    sigDeadline
                )
            ),
            signature
        );
        _cancelOrderSLA(trader, orderCommitment, cancelDigest);
    }

    function triggerSlaBreachWithSig(
        address trader,
        bytes32 orderCommitment,
        bytes32 breachEvidenceDigest,
        uint256 sigDeadline,
        bytes calldata signature
    ) external {
        _verifySigner(
            trader,
            sigDeadline,
            keccak256(
                abi.encode(
                    BREACH_TYPEHASH,
                    trader,
                    orderCommitment,
                    breachEvidenceDigest,
                    _useNonce(trader),
                    sigDeadline
                )
            ),
            signature
        );
        _triggerSlaBreach(trader, orderCommitment, breachEvidenceDigest);
    }

    // -------------------------------------------------------------------------
    // Trustless View & Selective-Disclosure Preimage Verification
    // -------------------------------------------------------------------------

    function computeRecordId(address trader, bytes32 orderCommitment) public pure returns (bytes32) {
        return keccak256(abi.encode(trader, orderCommitment));
    }

    function computeOrderCommitment(
        address trader,
        bytes32 traderSalt,
        bytes32 orderDigest,
        bytes32 quoteSigDigest,
        bytes32 tdxCreationRoot
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                COMMITMENT_DOMAIN,
                block.chainid,
                address(this),
                trader,
                traderSalt,
                orderDigest,
                quoteSigDigest,
                tdxCreationRoot
            )
        );
    }

    function getOrder(address trader, bytes32 orderCommitment) external view returns (OrderSLA memory) {
        return _orders[computeRecordId(trader, orderCommitment)];
    }

    function getOrderByRecordId(bytes32 recordId) external view returns (OrderSLA memory) {
        return _orders[recordId];
    }

    function getTraderCommitmentCount(address trader) external view returns (uint256) {
        return _traderCommitments[trader].length;
    }

    function getTraderCommitments(
        address trader,
        uint256 offset,
        uint256 limit
    ) external view returns (bytes32[] memory page) {
        bytes32[] storage all = _traderCommitments[trader];
        uint256 total = all.length;
        if (offset >= total || limit == 0) {
            return new bytes32[](0);
        }
        uint256 end = offset + limit;
        if (end > total) {
            end = total;
        }
        uint256 len = end - offset;
        page = new bytes32[](len);
        for (uint256 i = 0; i < len; ) {
            page[i] = all[offset + i];
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Zero-gas selective-disclosure preimage verifier for arbitrators or support teams.
     * @dev    Confirms that the privately disclosed preimage matches the on-chain `trader`-bound
     *         commitment and returns the immutable on-chain SLA timestamps and status.
     */
    function verifyPreimage(
        address trader,
        bytes32 orderCommitment,
        bytes32 traderSalt,
        bytes32 orderDigest,
        bytes32 quoteSigDigest,
        bytes32 tdxCreationRoot
    ) external view returns (bool matches, OrderSLA memory order) {
        bytes32 expected = computeOrderCommitment(
            trader,
            traderSalt,
            orderDigest,
            quoteSigDigest,
            tdxCreationRoot
        );
        order = _orders[computeRecordId(trader, orderCommitment)];
        matches = (expected == orderCommitment) && (order.status != OrderStatus.NONE)
            && (order.tdxCreationRoot == tdxCreationRoot);
    }

    function domainSeparatorV4() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // -------------------------------------------------------------------------
    // Internal State Machine
    // -------------------------------------------------------------------------

    function _registerOrderSLA(
        address trader,
        bytes32 orderCommitment,
        bytes32 tdxCreationRoot,
        uint32 slaWindowSec
    ) internal returns (bytes32 recordId) {
        if (trader == address(0)) revert ZeroTrader();
        if (orderCommitment == bytes32(0)) revert ZeroCommitment();
        if (tdxCreationRoot == bytes32(0)) revert ZeroDigest();
        if (slaWindowSec < MIN_SLA_WINDOW || slaWindowSec > MAX_SLA_WINDOW) {
            revert InvalidSlaWindow(slaWindowSec, MIN_SLA_WINDOW, MAX_SLA_WINDOW);
        }

        recordId = computeRecordId(trader, orderCommitment);
        if (_orders[recordId].status != OrderStatus.NONE) {
            revert CommitmentAlreadyExists(trader, orderCommitment);
        }

        uint64 nowTs = uint64(block.timestamp);
        uint64 deadline = nowTs + uint64(slaWindowSec);

        _orders[recordId] = OrderSLA({
            trader: trader,
            createdAt: nowTs,
            slaWindowSec: slaWindowSec,
            slaDeadline: deadline,
            resolvedAt: 0,
            status: OrderStatus.ACTIVE,
            tdxCreationRoot: tdxCreationRoot,
            resolutionDigest: bytes32(0)
        });
        _traderCommitments[trader].push(orderCommitment);
        unchecked {
            ++totalCommitments;
        }

        emit OrderSLARegistered(recordId, orderCommitment, trader, tdxCreationRoot, deadline);
    }

    function _confirmSettlement(
        address trader,
        bytes32 orderCommitment,
        bytes32 settlementProofDigest
    ) internal {
        if (settlementProofDigest == bytes32(0)) revert ZeroDigest();
        bytes32 recordId = computeRecordId(trader, orderCommitment);
        OrderSLA storage order = _requireActiveOrder(trader, orderCommitment, recordId);

        uint64 nowTs = uint64(block.timestamp);
        order.status = OrderStatus.SETTLED;
        order.resolvedAt = nowTs;
        order.resolutionDigest = settlementProofDigest;

        emit OrderSettled(recordId, orderCommitment, trader, settlementProofDigest, nowTs);
    }

    function _cancelOrderSLA(
        address trader,
        bytes32 orderCommitment,
        bytes32 cancelDigest
    ) internal {
        if (cancelDigest == bytes32(0)) revert ZeroDigest();
        bytes32 recordId = computeRecordId(trader, orderCommitment);
        OrderSLA storage order = _requireActiveOrder(trader, orderCommitment, recordId);

        uint64 nowTs = uint64(block.timestamp);
        order.status = OrderStatus.CANCELLED;
        order.resolvedAt = nowTs;
        order.resolutionDigest = cancelDigest;

        emit OrderCancelled(recordId, orderCommitment, trader, cancelDigest, nowTs);
    }

    function _triggerSlaBreach(
        address trader,
        bytes32 orderCommitment,
        bytes32 breachEvidenceDigest
    ) internal {
        if (breachEvidenceDigest == bytes32(0)) revert ZeroDigest();
        bytes32 recordId = computeRecordId(trader, orderCommitment);
        OrderSLA storage order = _requireActiveOrder(trader, orderCommitment, recordId);

        uint64 nowTs = uint64(block.timestamp);
        if (nowTs < order.slaDeadline) {
            revert SlaNotExpired(nowTs, order.slaDeadline);
        }

        order.status = OrderStatus.BREACHED;
        order.resolvedAt = nowTs;
        order.resolutionDigest = breachEvidenceDigest;

        emit SlaBreachRecorded(recordId, orderCommitment, trader, breachEvidenceDigest, nowTs);
    }

    function _requireActiveOrder(
        address trader,
        bytes32 orderCommitment,
        bytes32 recordId
    ) internal view returns (OrderSLA storage order) {
        order = _orders[recordId];
        if (order.status == OrderStatus.NONE) {
            revert OrderNotFound(trader, orderCommitment);
        }
        if (order.status != OrderStatus.ACTIVE) {
            revert InvalidOrderStatus(order.status, OrderStatus.ACTIVE);
        }
    }

    function _verifySigner(
        address trader,
        uint256 sigDeadline,
        bytes32 structHash,
        bytes calldata signature
    ) internal view {
        if (trader == address(0)) revert ZeroTrader();
        if (block.timestamp > sigDeadline) {
            revert SignatureExpired(block.timestamp, sigDeadline);
        }
        bytes32 digest = _hashTypedDataV4(structHash);
        (address recovered, ECDSA.RecoverError err, ) = ECDSA.tryRecoverCalldata(digest, signature);
        if (err != ECDSA.RecoverError.NoError || recovered != trader) {
            revert InvalidSignature();
        }
    }
}
