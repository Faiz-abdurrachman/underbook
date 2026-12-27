// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {UnderbookGuard} from "../src/UnderbookGuard.sol";

contract UnderbookGuardHandler is Test {
    UnderbookGuard public immutable guard;

    uint256[3] internal actorPks = [uint256(0xA11CE), uint256(0xB0B02), uint256(0xCAFE3)];
    address[3] public actors;
    address public relayer = address(0xBEEF);

    struct TrackedRecord {
        address trader;
        bytes32 commitment;
        bytes32 salt;
        bytes32 orderDigest;
        bytes32 quoteHash;
        bytes32 tdxRoot;
        uint32 slaWindow;
        uint64 createdAt;
        UnderbookGuard.OrderStatus lastStatus;
        bytes32 lastResolutionDigest;
    }

    TrackedRecord[] public tracked;
    mapping(address => uint256) public ghostTraderCount;
    uint256 public ghostTotalCommitments;
    uint256 public ghostEip712NoncesUsed;

    constructor(UnderbookGuard _guard) {
        guard = _guard;
        for (uint256 i = 0; i < 3; i++) {
            actors[i] = vm.addr(actorPks[i]);
        }
    }

    function _sign(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", guard.domainSeparatorV4(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _pushTracked(
        address trader,
        bytes32 commitment,
        bytes32 salt,
        bytes32 orderDigest,
        bytes32 quoteHash,
        bytes32 root,
        uint32 slaWindow
    ) internal {
        tracked.push(
            TrackedRecord({
                trader: trader,
                commitment: commitment,
                salt: salt,
                orderDigest: orderDigest,
                quoteHash: quoteHash,
                tdxRoot: root,
                slaWindow: slaWindow,
                createdAt: uint64(block.timestamp),
                lastStatus: UnderbookGuard.OrderStatus.ACTIVE,
                lastResolutionDigest: bytes32(0)
            })
        );
        ghostTraderCount[trader] += 1;
        ghostTotalCommitments += 1;
    }

    function registerDirect(uint8 actorSeed, bytes32 salt, bytes32 orderDigest, bytes32 quoteHash, bytes32 tdxRoot, uint32 rawWin)
        external
    {
        address trader = actors[actorSeed % 3];
        uint32 slaWindow = uint32(bound(rawWin, guard.MIN_SLA_WINDOW(), guard.MAX_SLA_WINDOW()));
        bytes32 root = tdxRoot == bytes32(0) ? keccak256("tdx-default") : tdxRoot;
        bytes32 commitment = guard.computeOrderCommitment(trader, salt, orderDigest, quoteHash, root);
        if (commitment == bytes32(0)) return;
        if (guard.getOrder(trader, commitment).status != UnderbookGuard.OrderStatus.NONE) return;

        vm.prank(trader);
        guard.registerOrderSLA(commitment, root, slaWindow);
        _pushTracked(trader, commitment, salt, orderDigest, quoteHash, root, slaWindow);
    }

    function _submitRegisterSig(uint256 idx, bytes32 commitment, bytes32 root, uint32 slaWindow) internal {
        address trader = actors[idx];
        uint256 sigDeadline = block.timestamp + 300;
        bytes memory sig = _sign(
            actorPks[idx],
            keccak256(
                abi.encode(guard.REGISTER_TYPEHASH(), trader, commitment, root, slaWindow, guard.nonces(trader), sigDeadline)
            )
        );
        vm.prank(relayer);
        guard.registerOrderSLAWithSig(trader, commitment, root, slaWindow, sigDeadline, sig);
        ghostEip712NoncesUsed += 1;
    }

    function registerWithSig(uint8 actorSeed, bytes32 salt, bytes32 orderDigest, bytes32 quoteHash, bytes32 tdxRoot, uint32 rawWin)
        external
    {
        uint256 idx = actorSeed % 3;
        address trader = actors[idx];
        uint32 slaWindow = uint32(bound(rawWin, guard.MIN_SLA_WINDOW(), guard.MAX_SLA_WINDOW()));
        bytes32 root = tdxRoot == bytes32(0) ? keccak256("tdx-sig-default") : tdxRoot;
        bytes32 commitment = guard.computeOrderCommitment(trader, salt, orderDigest, quoteHash, root);
        if (commitment == bytes32(0)) return;
        if (guard.getOrder(trader, commitment).status != UnderbookGuard.OrderStatus.NONE) return;

        _submitRegisterSig(idx, commitment, root, slaWindow);
        _pushTracked(trader, commitment, salt, orderDigest, quoteHash, root, slaWindow);
    }

    function warpTime(uint32 delta) external {
        uint256 step = bound(delta, 1, 7 days);
        vm.warp(block.timestamp + step);
    }

    function settle(uint256 recSeed, bytes32 digestSeed, bool viaSig) external {
        if (tracked.length == 0) return;
        TrackedRecord storage r = tracked[recSeed % tracked.length];
        if (r.lastStatus != UnderbookGuard.OrderStatus.ACTIVE) return;
        bytes32 digest = digestSeed == bytes32(0) ? keccak256("settle") : digestSeed;

        if (!viaSig) {
            vm.prank(r.trader);
            guard.confirmSettlement(r.commitment, digest);
        } else {
            uint256 sigDeadline = block.timestamp + 300;
            bytes memory sig = _sign(
                actorPks[_actorIdx(r.trader)],
                keccak256(abi.encode(guard.SETTLE_TYPEHASH(), r.trader, r.commitment, digest, guard.nonces(r.trader), sigDeadline))
            );
            vm.prank(relayer);
            guard.confirmSettlementWithSig(r.trader, r.commitment, digest, sigDeadline, sig);
            ghostEip712NoncesUsed += 1;
        }
        r.lastStatus = UnderbookGuard.OrderStatus.SETTLED;
        r.lastResolutionDigest = digest;
    }

    function cancel(uint256 recSeed, bytes32 digestSeed, bool viaSig) external {
        if (tracked.length == 0) return;
        TrackedRecord storage r = tracked[recSeed % tracked.length];
        if (r.lastStatus != UnderbookGuard.OrderStatus.ACTIVE) return;
        bytes32 digest = digestSeed == bytes32(0) ? keccak256("cancel") : digestSeed;

        if (!viaSig) {
            vm.prank(r.trader);
            guard.cancelOrderSLA(r.commitment, digest);
        } else {
            uint256 sigDeadline = block.timestamp + 300;
            bytes memory sig = _sign(
                actorPks[_actorIdx(r.trader)],
                keccak256(abi.encode(guard.CANCEL_TYPEHASH(), r.trader, r.commitment, digest, guard.nonces(r.trader), sigDeadline))
            );
            vm.prank(relayer);
            guard.cancelOrderSLAWithSig(r.trader, r.commitment, digest, sigDeadline, sig);
            ghostEip712NoncesUsed += 1;
        }
        r.lastStatus = UnderbookGuard.OrderStatus.CANCELLED;
        r.lastResolutionDigest = digest;
    }

    function breach(uint256 recSeed, bytes32 digestSeed, bool viaSig) external {
        if (tracked.length == 0) return;
        TrackedRecord storage r = tracked[recSeed % tracked.length];
        if (r.lastStatus != UnderbookGuard.OrderStatus.ACTIVE) return;
        uint64 deadline = r.createdAt + uint64(r.slaWindow);
        if (uint64(block.timestamp) < deadline) {
            vm.warp(deadline);
        }
        bytes32 digest = digestSeed == bytes32(0) ? keccak256("breach") : digestSeed;

        if (!viaSig) {
            vm.prank(r.trader);
            guard.triggerSlaBreach(r.commitment, digest);
        } else {
            uint256 sigDeadline = block.timestamp + 300;
            bytes memory sig = _sign(
                actorPks[_actorIdx(r.trader)],
                keccak256(abi.encode(guard.BREACH_TYPEHASH(), r.trader, r.commitment, digest, guard.nonces(r.trader), sigDeadline))
            );
            vm.prank(relayer);
            guard.triggerSlaBreachWithSig(r.trader, r.commitment, digest, sigDeadline, sig);
            ghostEip712NoncesUsed += 1;
        }
        r.lastStatus = UnderbookGuard.OrderStatus.BREACHED;
        r.lastResolutionDigest = digest;
    }

    function _actorIdx(address who) internal view returns (uint256) {
        for (uint256 i = 0; i < 3; i++) {
            if (actors[i] == who) return i;
        }
        revert("unknown actor");
    }

    function trackedLength() external view returns (uint256) {
        return tracked.length;
    }

    function getTracked(uint256 index) external view returns (TrackedRecord memory) {
        return tracked[index];
    }
}

contract UnderbookGuardInvariantTest is Test {
    UnderbookGuard internal guard;
    UnderbookGuardHandler internal handler;

    function setUp() public {
        vm.warp(1_767_225_600);
        guard = new UnderbookGuard(30, 30 days);
        handler = new UnderbookGuardHandler(guard);
        targetContract(address(handler));
    }

    /// @notice I-1 Conservation: totalCommitments == sum of per-trader commitment counts
    function invariant_TotalCommitmentsConservation() public view {
        uint256 sum = 0;
        for (uint256 i = 0; i < 3; i++) {
            address a = handler.actors(i);
            uint256 c = guard.getTraderCommitmentCount(a);
            assertEq(c, handler.ghostTraderCount(a));
            sum += c;
        }
        assertEq(guard.totalCommitments(), sum);
        assertEq(guard.totalCommitments(), handler.ghostTotalCommitments());
    }

    /// @notice I-2, I-3, I-4: State-machine immutability, SLA bounds, temporal breach integrity, preimage round-trip
    function invariant_StateMachineBoundsAndPreimageIntegrity() public view {
        uint256 n = handler.trackedLength();
        for (uint256 i = 0; i < n; i++) {
            UnderbookGuardHandler.TrackedRecord memory r = handler.getTracked(i);
            UnderbookGuard.OrderSLA memory order = guard.getOrder(r.trader, r.commitment);

            assertEq(order.trader, r.trader);
            assertEq(order.createdAt, r.createdAt);
            assertEq(order.slaWindowSec, r.slaWindow);
            assertGe(order.slaWindowSec, guard.MIN_SLA_WINDOW());
            assertLe(order.slaWindowSec, guard.MAX_SLA_WINDOW());
            assertEq(order.slaDeadline, r.createdAt + uint64(r.slaWindow));
            assertEq(order.tdxCreationRoot, r.tdxRoot);
            assertEq(uint8(order.status), uint8(r.lastStatus));

            if (order.status == UnderbookGuard.OrderStatus.BREACHED) {
                assertGe(order.resolvedAt, order.slaDeadline);
                assertTrue(order.resolutionDigest != bytes32(0));
                assertEq(order.resolutionDigest, r.lastResolutionDigest);
            } else if (order.status != UnderbookGuard.OrderStatus.ACTIVE) {
                assertGe(order.resolvedAt, order.createdAt);
                assertEq(order.resolutionDigest, r.lastResolutionDigest);
            } else {
                assertEq(order.resolvedAt, 0);
                assertEq(order.resolutionDigest, bytes32(0));
            }

            (bool matches,) = guard.verifyPreimage(
                r.trader, r.commitment, r.salt, r.orderDigest, r.quoteHash, r.tdxRoot
            );
            assertTrue(matches);
        }
    }

    /// @notice I-6 Pagination Safety: tail slice with type(uint256).max never overflows
    function invariant_PaginationMaxLimitSafe() public view {
        for (uint256 i = 0; i < 3; i++) {
            address a = handler.actors(i);
            uint256 total = guard.getTraderCommitmentCount(a);
            if (total > 0) {
                bytes32[] memory all = guard.getTraderCommitments(a, 0, type(uint256).max);
                assertEq(all.length, total);
                if (total > 1) {
                    bytes32[] memory tail = guard.getTraderCommitments(a, 1, type(uint256).max);
                    assertEq(tail.length, total - 1);
                }
            }
        }
    }

    /// @notice EIP-712 sequential nonce conservation across all actors
    function invariant_Eip712NonceConservation() public view {
        uint256 nonceSum = 0;
        for (uint256 i = 0; i < 3; i++) {
            nonceSum += guard.nonces(handler.actors(i));
        }
        assertEq(nonceSum, handler.ghostEip712NoncesUsed());
    }
}
