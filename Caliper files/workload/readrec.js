
'use strict';

const { WorkloadModuleBase } = require('@hyperledger/caliper-core');


class QueryAllPatientsWorkload extends WorkloadModuleBase {
    
    constructor() {
        super();
       
    }

    
    async initializeWorkloadModule(workerIndex, totalWorkers, roundIndex, roundArguments, sutAdapter, sutContext) {
        await super.initializeWorkloadModule(workerIndex, totalWorkers, roundIndex, roundArguments, sutAdapter, sutContext);
          console.log("i m initialized");
       
    }

    
    async submitTransaction() {
     //console.log("Inside Submit Transaction");
     //Admin_readPatient(ctx, patientId) 
       
        let args = {
            contractId: 'basic2',
            contractVersion: 'v1',
            contractFunction: 'Admin_readPatient',
            contractArguments: ['MRN0'],
            //timeout: 60,
            readOnly: true
        };

        await this.sutAdapter.sendRequests(args);
    }
}


function createWorkloadModule() {
    return new QueryAllPatientsWorkload();
}

module.exports.createWorkloadModule = createWorkloadModule;
