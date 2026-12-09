# B-HIE Framework: Blockchain-Optimized Framework for Secure and Dynamic Consent-Based Health Information Exchange

## Overview

This repository contains the implementation of the Blockchain-Optimized Framework for Secure and Dynamic Consent-Based Health Information Exchange (B-HIE).

The framework is designed to support secure health information exchange through blockchain-based dynamic consent management and attribute-based access control (ABAC). It enables patients to manage access permissions for their health information while supporting authorized healthcare stakeholders in requesting and accessing permitted records.

The implementation uses Hyperledger Fabric as the permissioned blockchain platform, JavaScript-based chaincode for smart contract execution, and Hyperledger Caliper for performance evaluation.

## Framework Components

The implementation consists of the following major components:

1. **Blockchain-based Consent Management:** Implements patient-centric consent operations, including consent creation, access requests, approval, and revocation.
2. **Attribute-Based Access Control (ABAC):** Implements identity and attribute-based authorization to regulate access to health information.
3. **Smart Contract Implementation:** Uses JavaScript chaincode to manage patient records and consent-related transactions.
4. **Health Information Exchange Application:** Provides application-level interaction with the blockchain network.
5. **Performance Benchmarking:** Uses Hyperledger Caliper to evaluate transaction performance under different workloads.

## Repository Structure

```text
B-HIE-Framework/
│
├── Chaincode/
│   ├── primary-contract.js
│   ├── primary-contract1.js
│   ├── initadminLedger.json
│   ├── initdoctorLedger.json
│   ├── inithospLedger.json
│   └── initpatientLedger.json
│
├── app/
│   ├── ABAC1.js
│   ├── enrollAdmin.js
│   ├── registerUser.js
│   └── query1.js
│
├── Caliper files/
│   ├── benchmarks/
│   │   └── rerun_fixed.yaml
│   ├── networks/
│   │   └── networkConfig.yaml
│   └── workload/
│       ├── createrec.js
│       ├── deleterec.js
│       └── readrec.js
│
├── Implementation steps.docx
├── index.js
├── .gitignore
└── README.md
```

## Implementation Details

### 1. Smart Contract Implementation

The `Chaincode` directory contains the JavaScript-based smart contract implementation.

The chaincode manages patient records and consent-related operations through blockchain transactions. The initial ledger JSON files provide the data required for initializing the respective records.

### 2. Application and Access Control

The `app` directory contains the application-level implementation.

- `ABAC1.js`: Implements attribute-based access control.
- `enrollAdmin.js`: Handles administrator enrollment.
- `registerUser.js`: Supports user registration.
- `query1.js`: Supports interaction with the blockchain network for querying records.

The application performs identity and authorization validation before invoking the relevant chaincode functions.

### 3. Performance Evaluation

The `Caliper files` directory contains the configuration and workload modules used for evaluating the blockchain implementation.

The benchmark configuration is maintained in `benchmarks/rerun_fixed.yaml`, while `networks/networkConfig.yaml` specifies the blockchain network configuration used for benchmarking.

The workload modules support the following operations:

- `createrec.js`: Record creation workload.
- `readrec.js`: Record reading workload.
- `deleterec.js`: Record deletion workload.

Hyperledger Caliper is used to evaluate transaction performance under different experimental workloads and configurations.

## Experimental Environment

The experimental implementation uses the following environment:

- Hyperledger Fabric: Version 2.4.6
- Hyperledger Caliper: Version 0.5.0
- Operating System: Ubuntu 18.04
- Processor: Intel Xeon Gold 6136, 3.0 GHz (2 processors)
- GPU: NVIDIA Tesla V100, 32 GB
- State database: CouchDB
- Ordering service: Raft

The above configuration describes the experimental environment used for the performance evaluation.

## Installation and Execution

The implementation requires a configured Hyperledger Fabric network and the corresponding Node.js and Hyperledger Caliper environments.

The general execution workflow is as follows:

1. Configure and start the Hyperledger Fabric network.
2. Deploy the B-HIE chaincode.
3. Initialize the ledger with the required initial records.
4. Enroll the administrator and register authorized users.
5. Configure the application-level ABAC mechanism.
6. Execute the application functions to interact with the blockchain network.
7. Configure the Caliper network and benchmark files.
8. Execute the required Caliper workloads to evaluate transaction performance.

Refer to `Implementation steps.docx` for the detailed implementation and execution procedure.

**Note:** The actual commands and configuration requirements depend on the Fabric network setup and the Node.js project dependencies used in the experimental environment.

## Reproducibility

The source code, chaincode, application modules, benchmark configurations, and workload scripts are provided to support examination and reproduction of the proposed framework.

To reproduce the experimental results, the same blockchain configuration, software versions, hardware environment, and benchmark workload settings should be considered.

Differences in network topology, hardware resources, software versions, and transaction workloads may influence the observed performance.

## Data and Security Considerations

The repository is intended for research and experimental purposes. The initial ledger files should contain dummy or synthetic records rather than identifiable patient information.

No private keys, passwords, access tokens, or confidential identity credentials should be included in the public repository.

Researchers should configure their own Hyperledger Fabric identities and network credentials before executing the implementation.

## Citation

If you use this implementation in your research, please cite the associated research article:

**Manuscript title:** Performance analysis of Blockchain-Optimized Framework for Secure and Dynamic Consent-Based Health Information Exchange.

The complete bibliographic details and DOI will be added following publication.

## License

The licensing terms for this research implementation will be specified separately.

## Contact

For questions regarding the implementation and research methodology, please contact the corresponding author through the contact information provided in the associated research publication.
