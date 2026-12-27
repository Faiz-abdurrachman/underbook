// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {UnderbookGuard} from "../../src/UnderbookGuard.sol";

/// @notice Echidna & Medusa stateful property harness for UnderbookGuard.
contract UnderbookGuardFuzz {
    UnderbookGuard public immutable guard;

    struct GhostOrder {
        address trader;
        bytes32 commitment;
        bytes32 salt;
        bytes32 orderDigest;
        bytes32 quoteHash;
        bytes32 tdxRoot;
        uint32 slaWindow;
        uint64 createdAt;
        UnderbookGuard.OrderStatus status;
    }

    GhostOrder[] internal ghostOrders;
    uint256 internal ghostTotal;
    bool internal terminalMutationBroken;
    bool internal prematureBreachBroken;
    bool internal paginationOverflowBroken;

    constructor() {
        guard = new UnderbookGuard(30, 30 days);
    }

    function handler_register(
        bytes32 salt,
        bytes32 orderDigest,
        bytes32 quoteHash,
        bytes32 tdxRoot,
        uint32 rawWindow
    ) public {
        bytes32 root = tdxRoot == bytes32(0) ? keccak256("medusa-tdx") : tdxRoot;
        uint32 minW = guard.MIN_SLA_WINDOW();
        uint32 maxW = guard.MAX_SLA_WINDOW();
        uint32 slaWindow = minW + (rawWindow % (maxW - minW + 1));

        bytes32 commitment = guard.computeOrderCommitment(address(this), salt, orderDigest, quoteHash, root);
        if (commitment == bytes32(0)) return;
        if (guard.getOrder(address(this), commitment).status != UnderbookGuard.OrderStatus.NONE) return;

        guard.registerOrderSLA(commitment, root, slaWindow);

        ghostOrders.push(
            GhostOrder({
                trader: address(this),
                commitment: commitment,
                salt: salt,
                orderDigest: orderDigest,
                quoteHash: quoteHash,
                tdxRoot: root,
                slaWindow: slaWindow,
                createdAt: uint64(block.timestamp),
                status: UnderbookGuard.OrderStatus.ACTIVE
            })
        );
        ghostTotal += 1;
    }

    function handler_settle(uint256 idxSeed, bytes32 digestSeed) public {
        if (ghostOrders.length == 0) return;
        GhostOrder storage g = ghostOrders[idxSeed % ghostOrders.length];
        bytes32 d = digestSeed == bytes32(0) ? keccak256("settle-fuzz") : digestSeed;
        if (g.status != UnderbookGuard.OrderStatus.ACTIVE) {
            try guard.confirmSettlement(g.commitment, d) {
                terminalMutationBroken = true;
            } catch {}
            return;
        }
        guard.confirmSettlement(g.commitment, d);
        g.status = UnderbookGuard.OrderStatus.SETTLED;
    }

    function handler_cancel(uint256 idxSeed, bytes32 digestSeed) public {
        if (ghostOrders.length == 0) return;
        GhostOrder storage g = ghostOrders[idxSeed % ghostOrders.length];
        bytes32 d = digestSeed == bytes32(0) ? keccak256("cancel-fuzz") : digestSeed;
        if (g.status != UnderbookGuard.OrderStatus.ACTIVE) {
            try guard.cancelOrderSLA(g.commitment, d) {
                terminalMutationBroken = true;
            } catch {}
            return;
        }
        guard.cancelOrderSLA(g.commitment, d);
        g.status = UnderbookGuard.OrderStatus.CANCELLED;
    }

    function handler_breach(uint256 idxSeed, bytes32 digestSeed) public {
        if (ghostOrders.length == 0) return;
        GhostOrder storage g = ghostOrders[idxSeed % ghostOrders.length];
        bytes32 d = digestSeed == bytes32(0) ? keccak256("breach-fuzz") : digestSeed;
        uint64 deadline = g.createdAt + uint64(g.slaWindow);

        if (g.status != UnderbookGuard.OrderStatus.ACTIVE) {
            try guard.triggerSlaBreach(g.commitment, d) {
                terminalMutationBroken = true;
            } catch {}
            return;
        }

        if (uint64(block.timestamp) < deadline) {
            try guard.triggerSlaBreach(g.commitment, d) {
                prematureBreachBroken = true;
            } catch {}
            return;
        }

        guard.triggerSlaBreach(g.commitment, d);
        g.status = UnderbookGuard.OrderStatus.BREACHED;
    }

    function handler_paginationEdge(uint256 offset, uint256 limit) public {
        uint256 total = guard.getTraderCommitmentCount(address(this));
        try guard.getTraderCommitments(address(this), offset, limit) returns (bytes32[] memory page) {
            if (offset >= total || limit == 0) {
                if (page.length != 0) paginationOverflowBroken = true;
            } else {
                uint256 expected = limit < (total - offset) ? limit : (total - offset);
                if (page.length != expected) paginationOverflowBroken = true;
            }
        } catch {
            paginationOverflowBroken = true;
        }
    }

    function fuzz_conservation() public view returns (bool) {
        return guard.totalCommitments() == ghostTotal
            && guard.getTraderCommitmentCount(address(this)) == ghostTotal;
    }

    function fuzz_state_machine_monotonic() public view returns (bool) {
        if (terminalMutationBroken || prematureBreachBroken) return false;
        for (uint256 i = 0; i < ghostOrders.length; i++) {
            GhostOrder storage g = ghostOrders[i];
            UnderbookGuard.OrderSLA memory o = guard.getOrder(g.trader, g.commitment);
            if (uint8(o.status) != uint8(g.status)) return false;
            if (o.slaDeadline != g.createdAt + uint64(g.slaWindow)) return false;
            if (o.status == UnderbookGuard.OrderStatus.BREACHED && o.resolvedAt < o.slaDeadline) return false;
            (bool ok,) = guard.verifyPreimage(g.trader, g.commitment, g.salt, g.orderDigest, g.quoteHash, g.tdxRoot);
            if (!ok) return false;
        }
        return true;
    }

    function fuzz_pagination_never_overflows() public view returns (bool) {
        if (paginationOverflowBroken) return false;
        uint256 total = guard.getTraderCommitmentCount(address(this));
        if (total > 1) {
            bytes32[] memory tail = guard.getTraderCommitments(address(this), 1, type(uint256).max);
            if (tail.length != total - 1) return false;
        }
        return true;
    }
}
