// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {UnderbookGuard} from "../src/UnderbookGuard.sol";

contract UnderbookGuardTest is Test {
    UnderbookGuard internal guard;

    uint256 internal traderPk = 0xA11CE;
    address internal trader;
    uint256 internal attackerPk = 0xBAD01;
    address internal attacker;
    address internal relayer = makeAddr("relayer");

    bytes32 internal constant SAMPLE_TDX_ROOT =
        keccak256("log.agentsonintents.com/checkpoint:22170:live");
    bytes32 internal constant SAMPLE_BREACH_DIGEST =
        keccak256("t/42926:fillStatus=FILLED:payoutStatus=FAILED");
    bytes32 internal constant SAMPLE_SETTLE_DIGEST =
        keccak256("payoutStatus=COMPLETED:tx=0x1234");
    bytes32 internal constant SAMPLE_CANCEL_DIGEST =
        keccak256("fillStatus=CANCELED:refunded");

    function setUp() public {
        trader = vm.addr(traderPk);
        attacker = vm.addr(attackerPk);
        vm.warp(1_767_225_600); // 2026-01-01T00:00:00Z
        guard = new UnderbookGuard(30, 30 days);
    }

    function _makeCommitment(address who, bytes32 salt, bytes32 orderDigest, bytes32 quoteHash)
        internal
        view
        returns (bytes32)
    {
        return guard.computeOrderCommitment(who, salt, orderDigest, quoteHash, SAMPLE_TDX_ROOT);
    }

    function _signDigest(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", guard.domainSeparatorV4(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    // -------------------------------------------------------------------------
    // 1. Constructor Validation
    // -------------------------------------------------------------------------

    function test_ConstructorRevertsInvalidWindow() public {
        vm.expectRevert(abi.encodeWithSelector(UnderbookGuard.InvalidWindowConfig.selector, 0, 100));
        new UnderbookGuard(0, 100);

        vm.expectRevert(abi.encodeWithSelector(UnderbookGuard.InvalidWindowConfig.selector, 100, 99));
        new UnderbookGuard(100, 99);
    }

    // -------------------------------------------------------------------------
    // 2. Direct Registration, Settlement, Cancellation, Breach
    // -------------------------------------------------------------------------

    function test_RegisterAndConfirmSettlement() public {
        bytes32 salt = keccak256("wallet-signed-deterministic-salt-1");
        bytes32 orderDigest = keccak256(abi.encode("ord_1", "BNB", "USDT", "BUY", 1e17, "450"));
        bytes32 quoteHash = keccak256("ed25519-quote-sig-1");
        bytes32 commitment = _makeCommitment(trader, salt, orderDigest, quoteHash);

        vm.prank(trader);
        bytes32 recordId = guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 30);

        assertEq(recordId, guard.computeRecordId(trader, commitment));
        assertEq(guard.totalCommitments(), 1);
        assertEq(guard.getTraderCommitmentCount(trader), 1);

        UnderbookGuard.OrderSLA memory order = guard.getOrder(trader, commitment);
        assertEq(order.trader, trader);
        assertEq(uint8(order.status), uint8(UnderbookGuard.OrderStatus.ACTIVE));
        assertEq(order.slaDeadline, uint64(block.timestamp) + 30);
        assertEq(order.tdxCreationRoot, SAMPLE_TDX_ROOT);

        vm.warp(block.timestamp + 12);
        vm.prank(trader);
        guard.confirmSettlement(commitment, SAMPLE_SETTLE_DIGEST);

        (bool matches, UnderbookGuard.OrderSLA memory verifiedOrder) =
            guard.verifyPreimage(trader, commitment, salt, orderDigest, quoteHash, SAMPLE_TDX_ROOT);

        assertTrue(matches);
        assertEq(uint8(verifiedOrder.status), uint8(UnderbookGuard.OrderStatus.SETTLED));
        assertEq(verifiedOrder.createdAt + 30, verifiedOrder.slaDeadline);
        assertEq(verifiedOrder.resolvedAt, verifiedOrder.createdAt + 12);
        assertEq(verifiedOrder.resolutionDigest, SAMPLE_SETTLE_DIGEST);
    }

    function test_RegisterAndCancel() public {
        bytes32 commitment = keccak256("cancel-me");
        vm.prank(trader);
        guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 60);

        vm.prank(trader);
        guard.cancelOrderSLA(commitment, SAMPLE_CANCEL_DIGEST);

        UnderbookGuard.OrderSLA memory order = guard.getOrder(trader, commitment);
        assertEq(uint8(order.status), uint8(UnderbookGuard.OrderStatus.CANCELLED));
        assertEq(order.resolutionDigest, SAMPLE_CANCEL_DIGEST);

        // Cannot double-resolve
        vm.prank(trader);
        vm.expectRevert(
            abi.encodeWithSelector(
                UnderbookGuard.InvalidOrderStatus.selector,
                UnderbookGuard.OrderStatus.CANCELLED,
                UnderbookGuard.OrderStatus.ACTIVE
            )
        );
        guard.confirmSettlement(commitment, SAMPLE_SETTLE_DIGEST);
    }

    function test_TriggerSlaBreachRequiresDeadlineExpiry() public {
        bytes32 commitment = keccak256("stuck-payout-42926");
        uint64 startTs = uint64(block.timestamp);
        vm.prank(trader);
        guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 30);

        // 1 second before deadline MUST revert
        vm.warp(startTs + 29);
        vm.prank(trader);
        vm.expectRevert(
            abi.encodeWithSelector(UnderbookGuard.SlaNotExpired.selector, startTs + 29, startTs + 30)
        );
        guard.triggerSlaBreach(commitment, SAMPLE_BREACH_DIGEST);

        // Exactly at deadline MUST succeed
        vm.warp(startTs + 30);
        vm.prank(trader);
        guard.triggerSlaBreach(commitment, SAMPLE_BREACH_DIGEST);

        UnderbookGuard.OrderSLA memory order = guard.getOrder(trader, commitment);
        assertEq(uint8(order.status), uint8(UnderbookGuard.OrderStatus.BREACHED));
        assertEq(order.resolutionDigest, SAMPLE_BREACH_DIGEST);
    }

    // -------------------------------------------------------------------------
    // 3. Anti-Front-Running Proof (Red-Team CRITICAL-2 Regression Test!)
    // -------------------------------------------------------------------------

    function test_AttackerCannotFrontRunTraderCommitment() public {
        bytes32 salt = keccak256("secret-salt");
        bytes32 orderDigest = keccak256("order-digest");
        bytes32 quoteHash = keccak256("quote-hash");
        bytes32 commitment = _makeCommitment(trader, salt, orderDigest, quoteHash);

        // Attacker copies commitment from mempool and registers it first
        vm.prank(attacker);
        bytes32 attackerRecordId = guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 30);

        // Trader MUST STILL be able to register under their own trader-bound recordId!
        vm.prank(trader);
        bytes32 traderRecordId = guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 30);

        assertTrue(attackerRecordId != traderRecordId);
        assertEq(guard.getOrder(trader, commitment).trader, trader);
        assertEq(guard.getOrder(attacker, commitment).trader, attacker);

        // verifyPreimage ONLY validates for the real trader (attacker's preimage check MUST be false!)
        (bool traderMatches,) =
            guard.verifyPreimage(trader, commitment, salt, orderDigest, quoteHash, SAMPLE_TDX_ROOT);
        (bool attackerMatches,) =
            guard.verifyPreimage(attacker, commitment, salt, orderDigest, quoteHash, SAMPLE_TDX_ROOT);
        assertTrue(traderMatches);
        assertFalse(attackerMatches);
    }

    // -------------------------------------------------------------------------
    // 4. Full EIP-712 *WithSig Parity & Replay Protection
    // -------------------------------------------------------------------------

    function test_Eip712RegisterAndBreachWithSigAndReplayProtection() public {
        bytes32 commitment = keccak256("sandbox-eip712-order");
        uint256 sigDeadline = block.timestamp + 300;
        uint256 nonce0 = guard.nonces(trader);

        bytes32 regStructHash = keccak256(
            abi.encode(
                guard.REGISTER_TYPEHASH(), trader, commitment, SAMPLE_TDX_ROOT, uint32(30), nonce0, sigDeadline
            )
        );
        bytes memory regSig = _signDigest(traderPk, regStructHash);

        // Relayer submits on behalf of trader (zero gas for sandbox judge!)
        vm.prank(relayer);
        guard.registerOrderSLAWithSig(trader, commitment, SAMPLE_TDX_ROOT, 30, sigDeadline, regSig);
        assertEq(guard.nonces(trader), 1);
        assertEq(guard.getOrder(trader, commitment).trader, trader);

        // Replaying the same signature MUST revert InvalidSignature (nonce already incremented!)
        vm.prank(relayer);
        vm.expectRevert(UnderbookGuard.InvalidSignature.selector);
        guard.registerOrderSLAWithSig(trader, commitment, SAMPLE_TDX_ROOT, 30, sigDeadline, regSig);

        // Warp past 30s SLA window and submit triggerSlaBreachWithSig
        vm.warp(block.timestamp + 31);
        uint256 nonce1 = guard.nonces(trader);
        bytes32 breachStructHash = keccak256(
            abi.encode(
                guard.BREACH_TYPEHASH(), trader, commitment, SAMPLE_BREACH_DIGEST, nonce1, sigDeadline
            )
        );
        bytes memory breachSig = _signDigest(traderPk, breachStructHash);

        vm.prank(relayer);
        guard.triggerSlaBreachWithSig(trader, commitment, SAMPLE_BREACH_DIGEST, sigDeadline, breachSig);
        assertEq(uint8(guard.getOrder(trader, commitment).status), uint8(UnderbookGuard.OrderStatus.BREACHED));
        assertEq(guard.nonces(trader), 2);
    }

    function test_Eip712ConfirmSettlementAndCancelWithSig() public {
        bytes32 c1 = keccak256("settle-sig");
        bytes32 c2 = keccak256("cancel-sig");
        uint256 sigDeadline = block.timestamp + 300;

        vm.startPrank(trader);
        guard.registerOrderSLA(c1, SAMPLE_TDX_ROOT, 30);
        guard.registerOrderSLA(c2, SAMPLE_TDX_ROOT, 30);
        vm.stopPrank();

        bytes memory settleSig = _signDigest(
            traderPk,
            keccak256(abi.encode(guard.SETTLE_TYPEHASH(), trader, c1, SAMPLE_SETTLE_DIGEST, uint256(0), sigDeadline))
        );
        vm.prank(relayer);
        guard.confirmSettlementWithSig(trader, c1, SAMPLE_SETTLE_DIGEST, sigDeadline, settleSig);
        assertEq(uint8(guard.getOrder(trader, c1).status), uint8(UnderbookGuard.OrderStatus.SETTLED));

        bytes memory cancelSig = _signDigest(
            traderPk,
            keccak256(abi.encode(guard.CANCEL_TYPEHASH(), trader, c2, SAMPLE_CANCEL_DIGEST, uint256(1), sigDeadline))
        );
        vm.prank(relayer);
        guard.cancelOrderSLAWithSig(trader, c2, SAMPLE_CANCEL_DIGEST, sigDeadline, cancelSig);
        assertEq(uint8(guard.getOrder(trader, c2).status), uint8(UnderbookGuard.OrderStatus.CANCELLED));
    }

    function test_Eip712RevertsOnWrongSignerOrExpiredSignature() public {
        bytes32 c = keccak256("bad-sig");
        uint256 sigDeadline = block.timestamp + 10;

        // Signed by attacker claiming to be trader
        bytes memory badSig = _signDigest(
            attackerPk,
            keccak256(abi.encode(guard.REGISTER_TYPEHASH(), trader, c, SAMPLE_TDX_ROOT, uint32(30), uint256(0), sigDeadline))
        );
        vm.prank(relayer);
        vm.expectRevert(UnderbookGuard.InvalidSignature.selector);
        guard.registerOrderSLAWithSig(trader, c, SAMPLE_TDX_ROOT, 30, sigDeadline, badSig);

        // Expired signature
        bytes memory validSig = _signDigest(
            traderPk,
            keccak256(abi.encode(guard.REGISTER_TYPEHASH(), trader, c, SAMPLE_TDX_ROOT, uint32(30), uint256(0), sigDeadline))
        );
        vm.warp(sigDeadline + 1);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(UnderbookGuard.SignatureExpired.selector, sigDeadline + 1, sigDeadline)
        );
        guard.registerOrderSLAWithSig(trader, c, SAMPLE_TDX_ROOT, 30, sigDeadline, validSig);
    }

    // -------------------------------------------------------------------------
    // 5. Pagination & Privacy-Invariance Assertion
    // -------------------------------------------------------------------------

    function test_PaginationBounds() public {
        vm.startPrank(trader);
        for (uint256 i = 0; i < 5; i++) {
            guard.registerOrderSLA(keccak256(abi.encode("ord", i)), SAMPLE_TDX_ROOT, 60);
        }
        vm.stopPrank();

        bytes32[] memory p1 = guard.getTraderCommitments(trader, 0, 2);
        assertEq(p1.length, 2);
        bytes32[] memory p2 = guard.getTraderCommitments(trader, 3, 10);
        assertEq(p2.length, 2);
        bytes32[] memory pEmpty = guard.getTraderCommitments(trader, 5, 2);
        assertEq(pEmpty.length, 0);
        bytes32[] memory pZeroLimit = guard.getTraderCommitments(trader, 0, 0);
        assertEq(pZeroLimit.length, 0);

        // Regression test for Audit Finding #1 (pagination-overflow on offset + type(uint256).max)
        bytes32[] memory pTailMax = guard.getTraderCommitments(trader, 1, type(uint256).max);
        assertEq(pTailMax.length, 4);
        assertEq(pTailMax[0], keccak256(abi.encode("ord", uint256(1))));
        assertEq(pTailMax[3], keccak256(abi.encode("ord", uint256(4))));
    }

    function test_GuardRevertBranchesAndViews() public {
        bytes32 c = keccak256("branch-check");

        // ZeroCommitment & ZeroDigest on register
        vm.startPrank(trader);
        vm.expectRevert(UnderbookGuard.ZeroCommitment.selector);
        guard.registerOrderSLA(bytes32(0), SAMPLE_TDX_ROOT, 30);

        vm.expectRevert(UnderbookGuard.ZeroDigest.selector);
        guard.registerOrderSLA(c, bytes32(0), 30);

        // InvalidSlaWindow below MIN and above MAX
        vm.expectRevert(
            abi.encodeWithSelector(UnderbookGuard.InvalidSlaWindow.selector, 29, 30, 30 days)
        );
        guard.registerOrderSLA(c, SAMPLE_TDX_ROOT, 29);

        vm.expectRevert(
            abi.encodeWithSelector(UnderbookGuard.InvalidSlaWindow.selector, 30 days + 1, 30, 30 days)
        );
        guard.registerOrderSLA(c, SAMPLE_TDX_ROOT, 30 days + 1);

        // OrderNotFound on resolve before register
        vm.expectRevert(abi.encodeWithSelector(UnderbookGuard.OrderNotFound.selector, trader, c));
        guard.confirmSettlement(c, SAMPLE_SETTLE_DIGEST);

        // ZeroDigest on settle, cancel, breach
        vm.expectRevert(UnderbookGuard.ZeroDigest.selector);
        guard.confirmSettlement(c, bytes32(0));
        vm.expectRevert(UnderbookGuard.ZeroDigest.selector);
        guard.cancelOrderSLA(c, bytes32(0));
        vm.expectRevert(UnderbookGuard.ZeroDigest.selector);
        guard.triggerSlaBreach(c, bytes32(0));

        // Register valid order, then verify CommitmentAlreadyExists & getOrderByRecordId
        bytes32 recId = guard.registerOrderSLA(c, SAMPLE_TDX_ROOT, 60);
        assertEq(guard.getOrderByRecordId(recId).trader, trader);

        vm.expectRevert(abi.encodeWithSelector(UnderbookGuard.CommitmentAlreadyExists.selector, trader, c));
        guard.registerOrderSLA(c, SAMPLE_TDX_ROOT, 60);
        vm.stopPrank();

        // ZeroTrader on *WithSig
        vm.prank(relayer);
        vm.expectRevert(UnderbookGuard.ZeroTrader.selector);
        guard.registerOrderSLAWithSig(address(0), c, SAMPLE_TDX_ROOT, 30, block.timestamp + 60, hex"");

        // verifyPreimage mismatch checks (wrong tdxRoot & nonexistent record)
        bytes32 salt = keccak256("salt-x");
        bytes32 od = keccak256("od-x");
        bytes32 qh = keccak256("qh-x");
        bytes32 realC = _makeCommitment(trader, salt, od, qh);
        vm.prank(trader);
        guard.registerOrderSLA(realC, SAMPLE_TDX_ROOT, 60);
        (bool badTdx,) = guard.verifyPreimage(trader, realC, salt, od, qh, keccak256("wrong-tdx"));
        assertFalse(badTdx);
        (bool badCommit,) = guard.verifyPreimage(trader, keccak256("missing"), salt, od, qh, SAMPLE_TDX_ROOT);
        assertFalse(badCommit);
    }

    function test_PrivacyInvarianceLogsContainZeroPlaintext() public {
        bytes32 salt = keccak256("deterministic-salt");
        bytes32 orderDigest = keccak256(abi.encode("BNB", "USDT", "25800", "450.00"));
        bytes32 quoteHash = keccak256("ed25519-quote");
        bytes32 commitment = _makeCommitment(trader, salt, orderDigest, quoteHash);

        vm.recordLogs();
        vm.prank(trader);
        guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, 30);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        // Log data ONLY contains (tdxCreationRoot, slaDeadline) = exactly 64 bytes!
        assertEq(logs[0].data.length, 64);
        assertEq(logs[0].topics.length, 4);
    }

    // -------------------------------------------------------------------------
    // 6. Fuzz Suite (256+ runs)
    // -------------------------------------------------------------------------

    function testFuzz_SlaWindowAndBreachTiming(
        bytes32 salt,
        bytes32 orderDigest,
        bytes32 quoteHash,
        uint32 rawWindow,
        uint32 warpOffset
    ) public {
        uint32 slaWindow = uint32(bound(rawWindow, 30, 30 days));
        bytes32 commitment = _makeCommitment(trader, salt, orderDigest, quoteHash);
        vm.assume(commitment != bytes32(0));

        uint64 startTs = uint64(block.timestamp);
        vm.prank(trader);
        guard.registerOrderSLA(commitment, SAMPLE_TDX_ROOT, slaWindow);

        uint32 boundedWarp = uint32(bound(warpOffset, 0, slaWindow + 3600));
        vm.warp(startTs + boundedWarp);

        vm.prank(trader);
        if (boundedWarp < slaWindow) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    UnderbookGuard.SlaNotExpired.selector, startTs + boundedWarp, startTs + slaWindow
                )
            );
            guard.triggerSlaBreach(commitment, SAMPLE_BREACH_DIGEST);
        } else {
            guard.triggerSlaBreach(commitment, SAMPLE_BREACH_DIGEST);
            assertEq(uint8(guard.getOrder(trader, commitment).status), uint8(UnderbookGuard.OrderStatus.BREACHED));
        }
    }

    function testFuzz_PaginationNeverOverflows(uint8 countSeed, uint256 offset, uint256 limit) public {
        uint256 count = bound(countSeed, 1, 12);
        vm.startPrank(trader);
        for (uint256 i = 0; i < count; i++) {
            guard.registerOrderSLA(keccak256(abi.encode("fuzz-page", i)), SAMPLE_TDX_ROOT, 30);
        }
        vm.stopPrank();

        bytes32[] memory page = guard.getTraderCommitments(trader, offset, limit);
        if (offset >= count || limit == 0) {
            assertEq(page.length, 0);
        } else {
            uint256 expected = limit < (count - offset) ? limit : (count - offset);
            assertEq(page.length, expected);
        }
    }
}
