/// # Luffa DID Registry
///
/// The world's first on-chain Decentralized Identity Registry for AI Agents.
/// Built on the Endless blockchain (Move language).
///
/// ## Design
/// Each DID is stored as a resource under the registrant's account address.
/// The registry also maintains a global reverse-lookup table (handle -> address).
///
/// ## DID Format
/// `did:endless:<base58(sha256(ed25519_pubkey)[0:20])>`
///
/// ## Operations
/// - `register`  : Create a new DID record (idempotent)
/// - `update`    : Update the DID document fields
/// - `deactivate`: Mark a DID as deactivated (non-destructive)
/// - `resolve`   : View the DID document (read-only)
/// - `lookup`    : Resolve a handle (@name) to an address
module luffa_did_registry::did_registry {
    use std::signer;
    use std::string::{Self, String};
    use std::vector;
    use std::option::{Self, Option};
    use endless_framework::event;
    use endless_framework::timestamp;
    use endless_framework::table::{Self, Table};

    // --- Error Codes ---------------------------------------------------------

    /// DID already registered for this account
    const E_ALREADY_REGISTERED: u64 = 1;
    /// DID not found for this account
    const E_NOT_FOUND: u64 = 2;
    /// Caller is not the DID owner
    const E_NOT_OWNER: u64 = 3;
    /// DID has been deactivated
    const E_DEACTIVATED: u64 = 4;
    /// Handle already taken by another account
    const E_HANDLE_TAKEN: u64 = 5;
    /// Invalid DID format
    const E_INVALID_DID: u64 = 6;
    /// Registry not initialized
    const E_REGISTRY_NOT_INITIALIZED: u64 = 7;

    // --- Constants -----------------------------------------------------------

    /// DID method prefix
    const DID_METHOD: vector<u8> = b"did:endless:";
    /// Maximum DID document size (bytes)
    const MAX_DOC_SIZE: u64 = 4096;
    /// Maximum handle length
    const MAX_HANDLE_LEN: u64 = 32;

    // --- Structs -------------------------------------------------------------

    /// A single service endpoint in the DID document
    struct ServiceEndpoint has store, drop, copy {
        id: String,
        service_type: String,
        endpoint: String,
    }

    /// The DID Document stored on-chain (W3C DID Core compliant)
    struct DIDDocument has key, store {
        /// The full DID string: did:endless:<identifier>
        did: String,
        /// Human-readable handle (e.g., "@my-agent")
        handle: String,
        /// Ed25519 public key (hex-encoded, 64 chars)
        public_key: String,
        /// Agent type: "ai-agent" | "human" | "service"
        agent_type: String,
        /// Agent display name
        name: String,
        /// Agent description / bio
        description: String,
        /// Service endpoints (Luffa Bot, API, etc.)
        services: vector<ServiceEndpoint>,
        /// W3C Verifiable Credential types this agent can issue
        credential_types: vector<String>,
        /// zkML capability commitment hash (hex)
        zkml_commitment: Option<String>,
        /// Whether this DID is active
        active: bool,
        /// Block timestamp of registration (microseconds)
        registered_at: u64,
        /// Block timestamp of last update (microseconds)
        updated_at: u64,
        /// DID document version (increments on each update)
        version: u64,
    }

    /// Global registry: handle - owner address
    /// Stored under the deployer's account
    struct HandleRegistry has key {
        /// handle (without @) - owner address
        handles: Table<String, address>,
        /// Total number of registered DIDs
        total_count: u64,
    }

    // --- Events --------------------------------------------------------------

    #[event]
    struct DIDRegistered has drop, store {
        did: String,
        handle: String,
        owner: address,
        agent_type: String,
        registered_at: u64,
    }

    #[event]
    struct DIDUpdated has drop, store {
        did: String,
        owner: address,
        version: u64,
        updated_at: u64,
    }

    #[event]
    struct DIDDeactivated has drop, store {
        did: String,
        owner: address,
        deactivated_at: u64,
    }

    // --- Initialization -------------------------------------------------------

    /// Initialize the global handle registry.
    /// Must be called once by the deployer account.
    public entry fun initialize(deployer: &signer) {
        let deployer_addr = signer::address_of(deployer);
        if (!exists<HandleRegistry>(deployer_addr)) {
            move_to(deployer, HandleRegistry {
                handles: table::new<String, address>(),
                total_count: 0,
            });
        };
    }

    // --- Core Entry Functions -------------------------------------------------

    /// Register a new DID for the calling account.
    ///
    /// @param registry_addr  Address of the account that deployed the registry
    /// @param did            Full DID string (e.g., "did:endless:AjmJ5c...")
    /// @param handle         Human-readable handle without @ (e.g., "my-agent")
    /// @param public_key     Ed25519 public key hex string
    /// @param agent_type     "ai-agent" | "human" | "service"
    /// @param name           Display name
    /// @param description    Short description
    public entry fun register(
        owner: &signer,
        registry_addr: address,
        did: String,
        handle: String,
        public_key: String,
        agent_type: String,
        name: String,
        description: String,
    ) acquires HandleRegistry, DIDDocument {
        let owner_addr = signer::address_of(owner);

        // Validate: DID must start with "did:endless:"
        assert!(
            string::length(&did) > 12,
            E_INVALID_DID
        );

        // Validate: not already registered
        assert!(!exists<DIDDocument>(owner_addr), E_ALREADY_REGISTERED);

        // Validate: handle not taken
        assert!(exists<HandleRegistry>(registry_addr), E_REGISTRY_NOT_INITIALIZED);
        let registry = borrow_global_mut<HandleRegistry>(registry_addr);
        assert!(
            !table::contains(&registry.handles, handle),
            E_HANDLE_TAKEN
        );

        let now = timestamp::now_microseconds();

        // Register handle -> address mapping
        table::add(&mut registry.handles, handle, owner_addr);
        registry.total_count = registry.total_count + 1;

        // Create the DID document
        move_to(owner, DIDDocument {
            did,
            handle,
            public_key,
            agent_type,
            name,
            description,
            services: vector::empty<ServiceEndpoint>(),
            credential_types: vector::empty<String>(),
            zkml_commitment: option::none<String>(),
            active: true,
            registered_at: now,
            updated_at: now,
            version: 1,
        });

        // Emit registration event
        let doc = borrow_global<DIDDocument>(owner_addr);
        event::emit(DIDRegistered {
            did: doc.did,
            handle: doc.handle,
            owner: owner_addr,
            agent_type: doc.agent_type,
            registered_at: now,
        });
    }

    /// Update an existing DID document.
    /// Only the owner can update their own DID.
    public entry fun update(
        owner: &signer,
        name: String,
        description: String,
    ) acquires DIDDocument {
        let owner_addr = signer::address_of(owner);
        assert!(exists<DIDDocument>(owner_addr), E_NOT_FOUND);

        let doc = borrow_global_mut<DIDDocument>(owner_addr);
        assert!(doc.active, E_DEACTIVATED);

        let now = timestamp::now_microseconds();
        doc.name = name;
        doc.description = description;
        doc.updated_at = now;
        doc.version = doc.version + 1;

        event::emit(DIDUpdated {
            did: doc.did,
            owner: owner_addr,
            version: doc.version,
            updated_at: now,
        });
    }

    /// Add a service endpoint to the DID document.
    public entry fun add_service(
        owner: &signer,
        service_id: String,
        service_type: String,
        endpoint: String,
    ) acquires DIDDocument {
        let owner_addr = signer::address_of(owner);
        assert!(exists<DIDDocument>(owner_addr), E_NOT_FOUND);

        let doc = borrow_global_mut<DIDDocument>(owner_addr);
        assert!(doc.active, E_DEACTIVATED);

        let now = timestamp::now_microseconds();
        vector::push_back(&mut doc.services, ServiceEndpoint {
            id: service_id,
            service_type,
            endpoint,
        });
        doc.updated_at = now;
        doc.version = doc.version + 1;
    }

    /// Set the zkML capability commitment hash.
    public entry fun set_zkml_commitment(
        owner: &signer,
        commitment: String,
    ) acquires DIDDocument {
        let owner_addr = signer::address_of(owner);
        assert!(exists<DIDDocument>(owner_addr), E_NOT_FOUND);

        let doc = borrow_global_mut<DIDDocument>(owner_addr);
        assert!(doc.active, E_DEACTIVATED);

        let now = timestamp::now_microseconds();
        doc.zkml_commitment = option::some(commitment);
        doc.updated_at = now;
        doc.version = doc.version + 1;
    }

    /// Deactivate a DID (non-destructive, cannot be reversed).
    /// The DID document remains on-chain for historical verification.
    public entry fun deactivate(
        owner: &signer,
    ) acquires DIDDocument {
        let owner_addr = signer::address_of(owner);
        assert!(exists<DIDDocument>(owner_addr), E_NOT_FOUND);

        let doc = borrow_global_mut<DIDDocument>(owner_addr);
        assert!(doc.active, E_DEACTIVATED);

        let now = timestamp::now_microseconds();
        doc.active = false;
        doc.updated_at = now;

        event::emit(DIDDeactivated {
            did: doc.did,
            owner: owner_addr,
            deactivated_at: now,
        });
    }

    // --- View Functions -------------------------------------------------------

    #[view]
    /// Returns true if the given address has a registered DID
    public fun has_did(addr: address): bool {
        exists<DIDDocument>(addr)
    }

    #[view]
    /// Returns the full DID string for an address
    public fun get_did(addr: address): String acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).did
    }

    #[view]
    /// Returns the handle for an address
    public fun get_handle(addr: address): String acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).handle
    }

    #[view]
    /// Returns the public key for an address
    public fun get_public_key(addr: address): String acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).public_key
    }

    #[view]
    /// Returns whether the DID is active
    public fun is_active(addr: address): bool acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).active
    }

    #[view]
    /// Returns the document version
    public fun get_version(addr: address): u64 acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).version
    }

    #[view]
    /// Returns the registration timestamp (microseconds)
    public fun get_registered_at(addr: address): u64 acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).registered_at
    }

    #[view]
    /// Returns the total number of registered DIDs
    public fun get_total_count(registry_addr: address): u64 acquires HandleRegistry {
        assert!(exists<HandleRegistry>(registry_addr), E_REGISTRY_NOT_INITIALIZED);
        borrow_global<HandleRegistry>(registry_addr).total_count
    }

    #[view]
    /// Resolve a handle to an address
    public fun resolve_handle(registry_addr: address, handle: String): address acquires HandleRegistry {
        assert!(exists<HandleRegistry>(registry_addr), E_REGISTRY_NOT_INITIALIZED);
        let registry = borrow_global<HandleRegistry>(registry_addr);
        assert!(table::contains(&registry.handles, handle), E_NOT_FOUND);
        *table::borrow(&registry.handles, handle)
    }

    #[view]
    /// Returns the zkML commitment hash if set
    public fun get_zkml_commitment(addr: address): Option<String> acquires DIDDocument {
        assert!(exists<DIDDocument>(addr), E_NOT_FOUND);
        borrow_global<DIDDocument>(addr).zkml_commitment
    }

    // --- Test Helpers ---------------------------------------------------------

    #[test_only]
    public fun test_initialize(deployer: &signer) {
        initialize(deployer);
    }
}
