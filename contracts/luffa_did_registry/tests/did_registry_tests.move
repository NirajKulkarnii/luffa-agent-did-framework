#[test_only]
module luffa_did_registry::did_registry_tests {
    use std::string;
    use std::signer;
    use endless_framework::timestamp;
    use luffa_did_registry::did_registry;

    // --- Test Setup -----------------------------------------------------------

    fun setup_test(framework: &signer, deployer: &signer) {
        timestamp::set_time_has_started_for_testing(framework);
        did_registry::test_initialize(deployer);
    }

    // --- Tests ----------------------------------------------------------------

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    public fun test_register_did(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);
        let agent_addr = signer::address_of(&agent);

        assert!(!did_registry::has_did(agent_addr), 0);

        did_registry::register(
            &agent,
            deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abcdef1234567890"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test Agent"),
            string::utf8(b"A test AI agent"),
        );

        assert!(did_registry::has_did(agent_addr), 1);
        assert!(did_registry::is_active(agent_addr), 2);
        assert!(did_registry::get_version(agent_addr) == 1, 3);
        assert!(
            did_registry::get_did(agent_addr) == string::utf8(b"did:endless:AjmJ5cTestDID"),
            4
        );
        assert!(
            did_registry::get_handle(agent_addr) == string::utf8(b"test-agent"),
            5
        );
        assert!(did_registry::get_total_count(deployer_addr) == 1, 6);
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    public fun test_update_did(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);
        let agent_addr = signer::address_of(&agent);

        did_registry::register(
            &agent,
            deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abcdef1234567890"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test Agent"),
            string::utf8(b"Original description"),
        );

        did_registry::update(
            &agent,
            string::utf8(b"Updated Agent"),
            string::utf8(b"Updated description"),
        );

        assert!(did_registry::get_version(agent_addr) == 2, 0);
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    public fun test_deactivate_did(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);
        let agent_addr = signer::address_of(&agent);

        did_registry::register(
            &agent,
            deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abcdef1234567890"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test Agent"),
            string::utf8(b"A test AI agent"),
        );

        assert!(did_registry::is_active(agent_addr), 0);
        did_registry::deactivate(&agent);
        assert!(!did_registry::is_active(agent_addr), 1);
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    public fun test_resolve_handle(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);
        let agent_addr = signer::address_of(&agent);

        did_registry::register(
            &agent,
            deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abcdef1234567890"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test Agent"),
            string::utf8(b"A test AI agent"),
        );

        let resolved = did_registry::resolve_handle(deployer_addr, string::utf8(b"test-agent"));
        assert!(resolved == agent_addr, 0);
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    public fun test_zkml_commitment(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);
        let agent_addr = signer::address_of(&agent);

        did_registry::register(
            &agent,
            deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abcdef1234567890"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test Agent"),
            string::utf8(b"A test AI agent"),
        );

        did_registry::set_zkml_commitment(
            &agent,
            string::utf8(b"0xdeadbeefcafe1234567890abcdef"),
        );

        let commitment = did_registry::get_zkml_commitment(agent_addr);
        assert!(std::option::is_some(&commitment), 0);
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent = @0xCAFE)]
    #[expected_failure(abort_code = 1)]
    public fun test_double_register_fails(
        framework: signer,
        deployer: signer,
        agent: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);

        did_registry::register(
            &agent, deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent"),
            string::utf8(b"ed25519:abc"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test"),
            string::utf8(b"Test"),
        );
        // Second registration should fail with E_ALREADY_REGISTERED
        did_registry::register(
            &agent, deployer_addr,
            string::utf8(b"did:endless:AjmJ5cTestDID"),
            string::utf8(b"test-agent-2"),
            string::utf8(b"ed25519:abc"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Test"),
            string::utf8(b"Test"),
        );
    }

    #[test(framework = @endless_framework, deployer = @luffa_did_registry, agent1 = @0xCAFE, agent2 = @0xBEEF)]
    #[expected_failure(abort_code = 5)]
    public fun test_duplicate_handle_fails(
        framework: signer,
        deployer: signer,
        agent1: signer,
        agent2: signer,
    ) {
        setup_test(&framework, &deployer);
        let deployer_addr = signer::address_of(&deployer);

        did_registry::register(
            &agent1, deployer_addr,
            string::utf8(b"did:endless:DID1"),
            string::utf8(b"same-handle"),
            string::utf8(b"ed25519:key1"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Agent 1"),
            string::utf8(b"First"),
        );
        // Agent2 tries to claim the same handle - should fail with E_HANDLE_TAKEN
        did_registry::register(
            &agent2, deployer_addr,
            string::utf8(b"did:endless:DID2"),
            string::utf8(b"same-handle"),
            string::utf8(b"ed25519:key2"),
            string::utf8(b"ai-agent"),
            string::utf8(b"Agent 2"),
            string::utf8(b"Second"),
        );
    }
}
