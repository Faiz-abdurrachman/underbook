// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {UnderbookGuard} from "../src/UnderbookGuard.sol";

contract DeployUnderbookGuard is Script {
    function run() external returns (UnderbookGuard guard) {
        // Testnet default: 30s min SLA window (live 60s judge demo); Mainnet/Arbitrum: 900s (15 min)
        uint256 rawMin = vm.envOr("MIN_SLA_WINDOW_SEC", uint256(30));
        uint256 rawMax = vm.envOr("MAX_SLA_WINDOW_SEC", uint256(30 days));
        require(rawMin <= type(uint32).max && rawMax <= type(uint32).max, "SLA window exceeds uint32");
        uint32 minSlaWindow = uint32(rawMin);
        uint32 maxSlaWindow = uint32(rawMax);

        vm.startBroadcast();
        guard = new UnderbookGuard(minSlaWindow, maxSlaWindow);
        vm.stopBroadcast();

        console2.log("UnderbookGuard deployed at:", address(guard));
        console2.log("Chain ID:", block.chainid);
        console2.log("MIN_SLA_WINDOW:", guard.MIN_SLA_WINDOW());
        console2.log("MAX_SLA_WINDOW:", guard.MAX_SLA_WINDOW());
    }
}
