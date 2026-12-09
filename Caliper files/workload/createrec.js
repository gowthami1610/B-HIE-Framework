
'use strict';

const { WorkloadModuleBase } = require('@hyperledger/caliper-core');

const age = ['19', '25', '35', '56', '43', '45', '39', '22', '27', '30'];
const weight = ['44.6','65','68.8','65','52','74.1','64','58.5','40','52'];
const height = ['152','161.5','165','148','161','165','156','159','158','150'];
const bmi = ['19.3','24.92116286','25.27089073','29.67494522','20.06095444','27.21763085','26.29848784','23.13990744','16.02307323','23.11111111'];
const bloodgroup = ['15','15','13','17','13','13','13','13','13','17','16'];
const pulserate = ['78','74','72','72','72','78','72','72','72','80'];


class CreateCarWorkload extends WorkloadModuleBase {
    
    constructor() {
        super();
        this.txIndex = 0;
    }

   
    async submitTransaction() {
        this.txIndex++;
        let MRNID = 'Client' + this.workerIndex + '_PATIENT' + this.txIndex.toString();
        let patientAge = age[Math.floor(Math.random() * age.length)];
        let patientWeight = weight[Math.floor(Math.random() * weight.length)];
        let patientHeight = height[Math.floor(Math.random() * height.length)];
        let patientBmi = bmi[Math.floor(Math.random() * bmi.length)];
        let patientBloodgroup = bloodgroup[Math.floor(Math.random() * bloodgroup.length)];
        let patientPulserate = pulserate[Math.floor(Math.random() * pulserate.length)];

        let args = {
            contractId: 'HIE',
            contractVersion: 'v1',
            contractFunction: 'Admin_createPatient',
            contractArguments: [MRNID, patientAge, patientWeight, patientHeight, patientBmi, patientBloodgroup, patientPulserate],
            timeout: 120
        };

        await this.sutAdapter.sendRequests(args);
    }
}


function createWorkloadModule() {
    return new CreateCarWorkload();
}

module.exports.createWorkloadModule = createWorkloadModule;
