
'use strict';

const { Contract } = require('fabric-contract-api');
//const { axios } = require('axios'); 
//const crypto = require('crypto');
let initPatients = require('./initpatientLedger.json');
let initDoctors = require('./initdoctorLedger.json');
let initAdmins = require('./initadminLedger.json');
let initHosp = require('./inithospLedger.json');

const VALID_CATEGORIES = [
    'clinical',
    'insurance',
    'medication',
    'vaccination'
];

// ==========================================
// CENTRALIZED IDENTITY AND ASSET VALIDATION
// ==========================================

function getCallerAttributes(ctx) {
    const identity = ctx.clientIdentity;

    return {
        mspId: identity.getMSPID(),
        certificateId: identity.getID(),
        role: identity.getAttributeValue('role'),
        patientId: identity.getAttributeValue('patientId'),
        doctorId: identity.getAttributeValue('doctorId'),
        hospitalId: identity.getAttributeValue('hospitalId'),
        insuranceId: identity.getAttributeValue('insuranceId'),
        pharmacyId: identity.getAttributeValue('pharmacyId'),
        phcId: identity.getAttributeValue('phcId'),
        emergencyAccess: identity.getAttributeValue('emergencyAccess')
    };
}

// Configure these values to match your actual Fabric MSP IDs.
// Do not assume Org1MSP / Org2MSP without checking your certificates.
const ROLE_MSP_MAP = {
    admin: ['Org1MSP'],
    patient: ['Org1MSP'],
    doctor: ['Org1MSP'],
    hospital: ['Org2MSP'],
    insurance: ['Org2MSP'],
    pharmacy: ['Org2MSP'],
    phc: ['Org2MSP']
};

function requireRole(ctx, allowedRoles) {
    const caller = getCallerAttributes(ctx);

    if (!caller.role || !allowedRoles.includes(caller.role)) {
        throw new Error('Access denied: unauthorized role');
    }

    const allowedMSPs = ROLE_MSP_MAP[caller.role];

    if (!allowedMSPs || !allowedMSPs.includes(caller.mspId)) {
        throw new Error(
            `Access denied: role ${caller.role} is not authorized for MSP ${caller.mspId}`
        );
    }

    return caller;
}

function requirePatientOwner(ctx, patientId) {
    const caller = requireRole(ctx, ['patient']);

    if (!caller.patientId || caller.patientId !== patientId) {
        throw new Error('Access denied: patient identity mismatch');
    }

    return caller;
}

  
async function queryPatientsPage(ctx, selector, pageSize, bookmark) {
    const size = Number(pageSize);

    if (!Number.isInteger(size) || size < 1 || size > 100) {
        throw new Error('Page size must be between 1 and 100');
    }

    const query = JSON.stringify({
        selector: {
            docType: 'patient',
            ...selector
        }
    });

    const result = await ctx.stub.getQueryResultWithPagination(
        query,
        size,
        bookmark || ''
    );

    const records = [];

    try {
        while (true) {
            const item = await result.iterator.next();

            if (item.value && item.value.value) {
                const patient = JSON.parse(
                    item.value.value.toString()
                );

                if (patient.docType === 'patient') {
                    records.push({
                        patientId: item.value.key,
                        patient: removeCredentials(patient)
                    });
                }
            }

            if (item.done) {
                break;
            }
        }
    } finally {
        await result.iterator.close();
    }

    return {
        records,
        bookmark: result.metadata.bookmark,
        fetchedRecordsCount: result.metadata.fetchedRecordsCount
    };
}


function requireDoctorIdentity(ctx, doctorId) {
    const caller = requireRole(ctx, ['doctor']);

    if (!caller.doctorId || caller.doctorId !== doctorId) {
        throw new Error('Access denied: doctor identity mismatch');
    }

    return caller;
}

function requireOrganizationIdentity(ctx, role, entityId) {
    const caller = requireRole(ctx, [role]);

    const identityMap = {
        hospital: caller.hospitalId,
        insurance: caller.insuranceId,
        pharmacy: caller.pharmacyId,
        phc: caller.phcId
    };

    if (!identityMap[role] || identityMap[role] !== entityId) {
        throw new Error(`Access denied: ${role} identity mismatch`);
    }

    return caller;
}

async function getAsset(ctx, assetId, expectedType) {
    if (!assetId || !assetId.trim()) {
        throw new Error('Asset ID cannot be empty');
    }

    const buffer = await ctx.stub.getState(assetId);

    if (!buffer || buffer.length === 0) {
        throw new Error(`${assetId} does not exist`);
    }

    const asset = JSON.parse(buffer.toString());

    if (asset.docType !== expectedType) {
        throw new Error(
            `Invalid asset type for ${assetId}. Expected ${expectedType}`
        );
    }

    return asset;
}


async function assetExists(ctx, assetId, expectedType) {
    if (!assetId || typeof assetId !== 'string' || !assetId.trim()) {
        throw new Error('Asset ID cannot be empty');
    }

    const buffer = await ctx.stub.getState(assetId);

    if (!buffer || buffer.length === 0) {
        return false;
    }

    let existing;

    try {
        existing = JSON.parse(buffer.toString());
    } catch (error) {
        throw new Error(`Ledger key ${assetId} is already occupied`);
    }

    if (existing.docType !== expectedType) {
        throw new Error(
            `Ledger key ${assetId} is already occupied by another asset type`
        );
    }

    return true;
}


async function getPatientAsset(ctx, patientId) {
    const patient = await getAsset(ctx, patientId, 'patient');

    if (patient.status === 'INACTIVE') {
        throw new Error('Patient account is inactive');
    }

    return patient;
}
async function getDoctorAsset(ctx, doctorId) {
    const doctor = await getAsset(ctx, doctorId, 'doctor');

    if (doctor.status === 'INACTIVE') {
        throw new Error('Doctor account is inactive');
    }

    return doctor;
}

function removeCredentials(asset) {
    const {
        password,
        pwdTemp,
        ...safeAsset
    } = asset;

    return safeAsset;
}
function getTxDate(ctx) {
    const ts = ctx.stub.getTxTimestamp();
    const secs = typeof ts.seconds.toNumber === 'function'
        ? ts.seconds.toNumber()
        : Number(ts.seconds);
    return new Date(secs * 1000);
}

function getTransactionTimestamp(ctx) {
    return getTxDate(ctx).toISOString();
}

// ==========================================
// STRUCTURED CONSENT MANAGEMENT
// ==========================================

function validateConsentInput(granteeType, granteeId, purpose, categories) {
    const validTypes = [
        'doctor',
        'hospital',
        'insurance',
        'pharmacy',
        'phc'
    ];

    if (!validTypes.includes(granteeType)) {
        throw new Error('Invalid consent grantee type');
    }

    if (!granteeId || !granteeId.trim()) {
        throw new Error('Grantee ID is required');
    }

    if (!purpose || !purpose.trim()) {
        throw new Error('Consent purpose is required');
    }

    if (
    !Array.isArray(categories) ||
    categories.length === 0 ||
    !categories.every(category =>
        typeof category === 'string' &&
        VALID_CATEGORIES.includes(category)
    ) ||
    new Set(categories).size !== categories.length
) {
    throw new Error('Invalid consent categories');
}
    
    if (
    granteeType === 'doctor' &&
    (
        purpose !== 'treatment' ||
        !categories.includes('clinical')
    )
) {
    throw new Error(
        'Doctor consent must specify treatment purpose and clinical data'
    );
}
}

async function createConsent(
    ctx,
    patientId,
    granteeType,
    granteeId,
    purpose,
    categories,
    expiresAt
) {
    validateConsentInput(
        granteeType,
        granteeId,
        purpose,
        categories
    );

    const caller = requirePatientOwner(ctx, patientId);

    const expiry = new Date(expiresAt);

    if (Number.isNaN(expiry.getTime()) || expiry <= getTxDate(ctx)) {
        throw new Error('Consent expiry must be a valid future date');
    }

    const consentId = ctx.stub.getTxID();

    const consent = {
        docType: 'consent',
        consentId,
        patientId,
        granteeType,
        granteeId,
        purpose,
        categories,
        grantedAt: getTransactionTimestamp(ctx),
        expiresAt: expiry.toISOString(),
        status: 'ACTIVE',
        revokedAt: null,
        changedBy: caller.patientId
    };

    const consentKey = ctx.stub.createCompositeKey(
        'consent',
        [patientId, granteeType, granteeId, consentId]
    );

    await ctx.stub.putState(
        consentKey,
        Buffer.from(JSON.stringify(consent))
    );

    return consent;
}

async function findActiveConsent(
    ctx,
    patientId,
    granteeType,
    granteeId,
    purpose,
    requiredCategory
) {
    const iterator = await ctx.stub.getStateByPartialCompositeKey(
        'consent',
        [patientId, granteeType, granteeId]
    );

    const now = getTxDate(ctx);
    let matchingConsent = null;

    try {
        while (true) {
            const result = await iterator.next();

            if (result.value && result.value.value) {
                const consent = JSON.parse(
                    result.value.value.toString()
                );

                const expiry = new Date(consent.expiresAt);

                if (
                    consent.status === 'ACTIVE' &&
                    expiry > now &&
                    consent.purpose === purpose &&
                    Array.isArray(consent.categories) &&
                    consent.categories.includes(requiredCategory)
                ) {
                    matchingConsent = consent;
                    break;
                }
            }

            if (result.done) {
                break;
            }
        }
    } finally {
        await iterator.close();
    }

    if (!matchingConsent) {
        throw new Error(
            'Access denied: no active consent for this purpose and data category'
        );
    }

    return matchingConsent;
}

async function revokeConsent(
    ctx,
    patientId,
    granteeType,
    granteeId,
    consentId
) {
    const caller = requirePatientOwner(ctx, patientId);

    const consentKey = ctx.stub.createCompositeKey(
        'consent',
        [patientId, granteeType, granteeId, consentId]
    );

    const buffer = await ctx.stub.getState(consentKey);

    if (!buffer || buffer.length === 0) {
        throw new Error('Consent record does not exist');
    }

    const consent = JSON.parse(buffer.toString());

    if (consent.status !== 'ACTIVE') {
        throw new Error('Consent is not active');
    }

    consent.status = 'REVOKED';
    consent.revokedAt = getTransactionTimestamp(ctx);
    consent.changedBy = caller.patientId;

    await ctx.stub.putState(
        consentKey,
        Buffer.from(JSON.stringify(consent))
    );

    return 'Consent revoked successfully';
}


// ==========================================
// CONTROLLED EMERGENCY ACCESS HELPERS
// ==========================================

function requireEmergencyDoctor(ctx, doctorId) {
    const caller = requireDoctorIdentity(ctx, doctorId);

    if (caller.emergencyAccess !== 'true') {
        throw new Error(
            'Access denied: doctor is not authorized for emergency access'
        );
    }

    return caller;
}


async function getActiveEmergencyGrant(
    ctx,
    patientId,
    doctorId,
    grantId
) {
    const caller = requireEmergencyDoctor(ctx, doctorId);

    if (!patientId || !grantId) {
        throw new Error('Patient ID and grant ID are required');
    }

    const key = ctx.stub.createCompositeKey(
        'emergencyAccess',
        [patientId, doctorId, grantId]
    );

    const buffer = await ctx.stub.getState(key);

    if (!buffer || buffer.length === 0) {
        throw new Error('Emergency authorization does not exist');
    }

    const grant = JSON.parse(buffer.toString());

   if (
    grant.docType !== 'emergencyAccess' ||
    grant.grantId !== grantId ||
    grant.patientId !== patientId ||
    grant.granteeType !== 'doctor' ||
    grant.granteeId !== doctorId ||
    grant.status !== 'ACTIVE' ||
    grant.purpose !== 'emergency-treatment' ||
    !Array.isArray(grant.categories) ||
    grant.categories.length !== 1 ||
    grant.categories[0] !== 'clinical'
) {
    throw new Error('Emergency authorization is invalid');
}

    const expiry = new Date(grant.expiresAt);

    if (
        Number.isNaN(expiry.getTime()) ||
        expiry <= getTxDate(ctx)
    ) {
        throw new Error('Emergency authorization has expired');
    }

    return { key, grant };
}


async function writeEmergencyAudit(ctx, grant, action) {
    const txId = ctx.stub.getTxID();

    const audit = {
        docType: 'emergencyAudit',
        eventId: txId,
        grantId: grant.grantId,
        patientId: grant.patientId,
        doctorId: grant.granteeId,
        mspId: getCallerAttributes(ctx).mspId,
        action,
        purpose: grant.purpose,
        justification: grant.justification,
        timestamp: getTransactionTimestamp(ctx)
    };

    const key = ctx.stub.createCompositeKey(
        'emergencyAudit',
        [grant.patientId, txId]
    );

    await ctx.stub.putState(
        key,
        Buffer.from(JSON.stringify(audit))
    );

    return audit;
}


class PatientContract extends Contract {

    
async initLedger(ctx) {
    requireRole(ctx, ['admin']);

    const markerKey = 'SYSTEM~LEDGER_INITIALIZED';
    const marker = await ctx.stub.getState(markerKey);

    if (marker && marker.length > 0) {
        return 'Ledger has already been initialized';
    }

    const seedGroups = [
        { prefix: 'MRN', records: initPatients, type: 'patient' },
        { prefix: 'DOC', records: initDoctors, type: 'doctor' },
        { prefix: 'ADMIN', records: initAdmins, type: 'admin' },
        { prefix: 'HOSP', records: initHosp, type: 'hospital' }
    ];

    for (const group of seedGroups) {
        for (let i = 0; i < group.records.length; i++) {
            const key = group.prefix + i;

            const existing = await ctx.stub.getState(key);

            if (existing && existing.length > 0) {
                continue;
            }

            const record = JSON.parse(
                JSON.stringify(group.records[i])
            );

            record.docType = group.type;

            // Remove legacy credentials from seeded records.
            delete record.password;
            delete record.pwdTemp;

            await ctx.stub.putState(
                key,
                Buffer.from(JSON.stringify(record))
            );
        }
    }

    await ctx.stub.putState(
        markerKey,
        Buffer.from(JSON.stringify({
            initialized: true,
            initializedAt: getTransactionTimestamp(ctx),
            initializedBy: getCallerAttributes(ctx).certificateId
        }))
    );

    return 'Ledger initialized successfully';
}




async Admin_migrateLegacyRecords(ctx, pageSize) {
    const caller = requireRole(ctx, ['admin']);

    const markerKey = 'SYSTEM~LEGACY_MIGRATION_V1';
    const progressKey = 'SYSTEM~LEGACY_MIGRATION_PROGRESS';

    // Check whether migration has already completed.
    const marker = await ctx.stub.getState(markerKey);

    if (marker && marker.length > 0) {
        return {
            completed: true,
            message: 'Legacy migration already completed'
        };
    }

    // Validate page size.
    const size = Number(pageSize);

    if (!Number.isInteger(size) || size < 1 || size > 100) {
        throw new Error('Page size must be between 1 and 100');
    }

    // Retrieve the previously saved migration bookmark.
    const progressBuffer = await ctx.stub.getState(progressKey);

    let bookmark = '';

    if (progressBuffer && progressBuffer.length > 0) {
        const progress = JSON.parse(progressBuffer.toString());

        if (progress.completed === true) {
            throw new Error('Migration progress is already completed');
        }

        bookmark = progress.bookmark || '';
    }

    // Fetch the next page using the stored bookmark.
    const page = await ctx.stub.getStateByRangeWithPagination(
        '',
        '',
        size,
        bookmark
    );

    let updatedCount = 0;

    try {
        while (true) {
            const result = await page.iterator.next();

            if (result.value && result.value.value) {
                let asset;

                try {
                    asset = JSON.parse(
                        result.value.value.toString()
                    );
                } catch (error) {
                    asset = null;
                }

                if (
                    asset &&
                    [
                        'patient',
                        'doctor',
                        'admin',
                        'hospital'
                    ].includes(asset.docType)
                ) {
                    let changed = false;

                    if (
                        Object.prototype.hasOwnProperty.call(
                            asset, 'password'
                        )
                    ) {
                        delete asset.password;
                        changed = true;
                    }

                    if (
                        Object.prototype.hasOwnProperty.call(
                            asset, 'pwdTemp'
                        )
                    ) {
                        delete asset.pwdTemp;
                        changed = true;
                    }

                    if (
                        asset.docType === 'patient' &&
                        Object.prototype.hasOwnProperty.call(
                            asset, 'permissionGranted'
                        )
                    ) {
                        delete asset.permissionGranted;
                        changed = true;
                    }

                    if (changed) {
                        await ctx.stub.putState(
                            result.value.key,
                            Buffer.from(JSON.stringify(asset))
                        );

                        updatedCount++;
                    }
                }
            }

            if (result.done) {
                break;
            }
        }
    } finally {
        await page.iterator.close();
    }

    // Obtain the next bookmark.
    const nextBookmark = page.metadata.bookmark || '';

    const completed = nextBookmark === '';

    // Save migration progress in the ledger.
    await ctx.stub.putState(
        progressKey,
        Buffer.from(JSON.stringify({
            bookmark: nextBookmark,
            completed,
            updatedAt: getTransactionTimestamp(ctx),
            updatedBy: caller.certificateId
        }))
    );

    // Mark migration as permanently completed.
    if (completed) {
        await ctx.stub.putState(
            markerKey,
            Buffer.from(JSON.stringify({
                completed: true,
                completedAt: getTransactionTimestamp(ctx),
                completedBy: caller.certificateId
            }))
        );
    }

    return {
        updatedCount,
        bookmark: nextBookmark,
        completed,
        message: completed
            ? 'Legacy migration completed successfully'
            : 'Migration page processed successfully. Invoke again to continue.'
    };
}



async Doctor_ActivateEmergencyAccess(
    ctx,
    patientId,
    doctorId,
    justification,
    durationMinutes
) {
    const caller = requireEmergencyDoctor(ctx, doctorId);

    await getDoctorAsset(ctx, caller.doctorId);
    await getPatientAsset(ctx, patientId);

    if (
        !justification ||
        justification.trim().length < 15
    ) {
        throw new Error(
            'A detailed emergency justification is required'
        );
    }

    const duration = Number(durationMinutes);

    if (
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 30
    ) {
        throw new Error(
            'Emergency access duration must be between 1 and 30 minutes'
        );
    }

    const activatedAt = getTxDate(ctx);

    const expiresAt = new Date(
        activatedAt.getTime() + duration * 60 * 1000
    );

    const grantId = ctx.stub.getTxID();

    const grant = {
        docType: 'emergencyAccess',
        grantId,
        patientId,
        granteeType: 'doctor',
        granteeId: caller.doctorId,
        purpose: 'emergency-treatment',
        categories: ['clinical'],
        justification: justification.trim(),
        activatedAt: activatedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        status: 'ACTIVE',
        activatedBy: caller.doctorId,
        certificateId: caller.certificateId,
        mspId: caller.mspId
    };

    const key = ctx.stub.createCompositeKey(
        'emergencyAccess',
        [patientId, caller.doctorId, grantId]
    );

    await ctx.stub.putState(
        key,
        Buffer.from(JSON.stringify(grant))
    );

    await writeEmergencyAudit(
        ctx,
        grant,
        'EMERGENCY_ACCESS_ACTIVATED'
    );

    return grant;
}
    
async Doctor_EmergencyReadPatients(
    ctx,
    patientId,
    doctorId,
    grantId
) {
    const caller = requireEmergencyDoctor(ctx, doctorId);

    await getDoctorAsset(ctx, caller.doctorId);

    const patient = await getPatientAsset(ctx, patientId);

    const result = await getActiveEmergencyGrant(
        ctx,
        patientId,
        caller.doctorId,
        grantId
    );

    const grant = result.grant;

    const patientDetails = {
        patientId,
        bloodGroup: patient.bloodGroup,
        allergies: patient.allergies,
        symptoms: patient.symptoms,
        diagnosis: patient.diagnosis,
        treatment: patient.treatment,
        followUp: patient.followUp
    };

    // Persist an audit event for this emergency read.
    await writeEmergencyAudit(
        ctx,
        grant,
        'EMERGENCY_PATIENT_DATA_READ'
    );

    return patientDetails;
}


async Doctor_CloseEmergencyAccess(
    ctx,
    patientId,
    doctorId,
    grantId
) {
    const caller = requireEmergencyDoctor(ctx, doctorId);

    // Validate and retrieve the active emergency grant
    const result = await getActiveEmergencyGrant(
        ctx,
        patientId,
        caller.doctorId,
        grantId
    );

    const grant = result.grant;
    const key = result.key;

    // Close emergency access
    grant.status = 'CLOSED';
    grant.closedAt = getTransactionTimestamp(ctx);
    grant.closedBy = caller.doctorId;

    await ctx.stub.putState(
        key,
        Buffer.from(JSON.stringify(grant))
    );

    // Record emergency access closure in audit ledger
    await writeEmergencyAudit(
        ctx,
        grant,
        'EMERGENCY_ACCESS_CLOSED'
    );

    return 'Emergency access closed successfully';
}


async Admin_ReadEmergencyAudit(
    ctx,
    patientId,
    eventId
) {
    requireRole(ctx, ['admin']);

    const key = ctx.stub.createCompositeKey(
        'emergencyAudit',
        [patientId, eventId]
    );

    const buffer = await ctx.stub.getState(key);

    if (!buffer || buffer.length === 0) {
        throw new Error('Emergency audit record does not exist');
    }

    return JSON.parse(buffer.toString());
}
    
// ==========================================
// PATIENT CONSENT TRANSACTIONS
// ==========================================

async Patient_grantConsent(
    ctx,
    patientId,
    granteeType,
    granteeId,
    purpose,
    categoriesJson,
    expiresAt
) {
    const categories = JSON.parse(categoriesJson);

    return createConsent(
        ctx,
        patientId,
        granteeType,
        granteeId,
        purpose,
        categories,
        expiresAt
    );
}

async Patient_revokeConsent(
    ctx,
    patientId,
    granteeType,
    granteeId,
    consentId
) {
    return revokeConsent(
        ctx,
        patientId,
        granteeType,
        granteeId,
        consentId
    );
}

// A doctor can only submit a request. This does NOT grant access.
async Doctor_requestAccessfromPatient(
    ctx,
    patientId,
    doctorId,
    purpose,
    categoriesJson
) {
    const caller = requireDoctorIdentity(ctx, doctorId);

    await getPatientAsset(ctx, patientId);
    await getDoctorAsset(ctx, caller.doctorId);

    if (!purpose || !purpose.trim()) {
        throw new Error('Purpose is required');
    }

    const categories = JSON.parse(categoriesJson);
    
    validateConsentInput(
    'doctor',
    caller.doctorId,
    purpose,
    categories
);

    if (!Array.isArray(categories) || categories.length === 0) {
        throw new Error('At least one requested category is required');
    }

    const requestId = ctx.stub.getTxID();

    const request = {
        docType: 'accessRequest',
        requestId,
        patientId,
        granteeType: 'doctor',
        granteeId: caller.doctorId,
        purpose,
        categories,
        status: 'PENDING',
        requestedAt: getTransactionTimestamp(ctx),
        changedBy: caller.doctorId
    };

    const requestKey = ctx.stub.createCompositeKey(
        'accessRequest',
        [patientId, requestId]
    );

    await ctx.stub.putState(
        requestKey,
        Buffer.from(JSON.stringify(request))
    );

    return request;
}

async Patient_approveAccessRequest(
    ctx,
    patientId,
    requestId,
    expiresAt
) {
    const caller = requirePatientOwner(ctx, patientId);

    const requestKey = ctx.stub.createCompositeKey(
        'accessRequest',
        [patientId, requestId]
    );

    const buffer = await ctx.stub.getState(requestKey);

    if (!buffer || buffer.length === 0) {
        throw new Error('Access request does not exist');
    }

    const request = JSON.parse(buffer.toString());

    if (request.status !== 'PENDING') {
        throw new Error('Access request is not pending');
    }

    const consent = await createConsent(
        ctx,
        patientId,
        request.granteeType,
        request.granteeId,
        request.purpose,
        request.categories,
        expiresAt
    );

    request.status = 'APPROVED';
    request.approvedAt = getTransactionTimestamp(ctx);
    request.consentId = consent.consentId;
    request.changedBy = caller.patientId;

    await ctx.stub.putState(
        requestKey,
        Buffer.from(JSON.stringify(request))
    );

    return {
        message: 'Access request approved',
        consentId: consent.consentId
    };
}

async Patient_rejectAccessRequest(ctx, patientId, requestId) {
    const caller = requirePatientOwner(ctx, patientId);

    const requestKey = ctx.stub.createCompositeKey(
        'accessRequest',
        [patientId, requestId]
    );

    const buffer = await ctx.stub.getState(requestKey);

    if (!buffer || buffer.length === 0) {
        throw new Error('Access request does not exist');
    }

    const request = JSON.parse(buffer.toString());

    if (request.status !== 'PENDING') {
        throw new Error('Access request is not pending');
    }

    request.status = 'REJECTED';
    request.rejectedAt = getTransactionTimestamp(ctx);
    request.changedBy = caller.patientId;

    await ctx.stub.putState(
        requestKey,
        Buffer.from(JSON.stringify(request))
    );

    return 'Access request rejected';
}

   
//PatientContract

   
async Patient_updatePatient(
    ctx,
    patientId,
    newFirstname,
    newLastName,
    newAge,
    newPhoneNumber,
    newEmergPhoneNumber,
    newAddress
) {
    const caller = requirePatientOwner(ctx, patientId);
    const patient = await getPatientAsset(ctx, patientId);

    let changed = false;

    const updates = {
        firstName: newFirstname,
        lastName: newLastName,
        age: newAge,
        phoneNumber: newPhoneNumber,
        emergPhoneNumber: newEmergPhoneNumber,
        address: newAddress
    };

    for (const [field, value] of Object.entries(updates)) {
        if (value !== null && value !== undefined && value !== '') {
            patient[field] = value;
            changed = true;
        }
    }

    // Passwords are not stored or updated through chaincode.
    patient.changedBy = caller.patientId;

    if (!changed) {
        return 'No patient information was changed';
    }

    await ctx.stub.putState(
        patientId,
        Buffer.from(JSON.stringify(patient))
    );

    return 'Patient information updated successfully';
}
 

async Patient_readPatient(ctx, patientId) {
    requirePatientOwner(ctx, patientId);

    const patient = await getPatientAsset(ctx, patientId);

    return removeCredentials(patient);
}
   

async Patient_grantAccessToDoctor(
    ctx,
    patientId,
    doctorId,
    purpose,
    categoriesJson,
    expiresAt
) {
    return this.Patient_grantConsent(
        ctx,
        patientId,
        'doctor',
        doctorId,
        purpose,
        categoriesJson,
        expiresAt
    );
}

async Patient_revokeAccessFromDoctor(
    ctx,
    patientId,
    doctorId,
    consentId
) {
    return this.Patient_revokeConsent(
        ctx,
        patientId,
        'doctor',
        doctorId,
        consentId
    );
}


//DoctorContract

    async doctorExists(ctx, doctorId) {
    try {
        await getDoctorAsset(ctx, doctorId);
        return true;
    } catch (error) {
        if (error.message.includes('does not exist')) {
            return false;
        }
        throw error;
    }
}


  async Doctor_readDoctor(ctx, doctorId) {
    const caller = requireDoctorIdentity(ctx, doctorId);

    const doctor = await getDoctorAsset(ctx, caller.doctorId);

    return removeCredentials(doctor);
}


    

async Doctor_ReadPatients(ctx, patientId, doctorId) {
    const caller = requireDoctorIdentity(ctx, doctorId);

    await getDoctorAsset(ctx, caller.doctorId);

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'doctor',
        caller.doctorId,
        'treatment',
        'clinical'
    );

    return {
        patientId,
        firstName: patient.firstName,
        lastName: patient.lastName,
        age: patient.age,
        bloodGroup: patient.bloodGroup,
        allergies: patient.allergies,
        symptoms: patient.symptoms,
        diagnosis: patient.diagnosis,
        treatment: patient.treatment,
        followUp: patient.followUp
    };
}



   async Doctor_updateDoctor(
    ctx,
    doctorId,
    firstName,
    lastName,
    age,
    phoneNumber,
    address,
    bloodGroup,
    fields
) {
    const caller = requireDoctorIdentity(ctx, doctorId);

    const doctor = await getDoctorAsset(ctx, caller.doctorId);

    const updates = {
        firstName,
        lastName,
        age,
        phoneNumber,
        address,
        bloodGroup,
        fields
    };

    for (const [field, value] of Object.entries(updates)) {
        if (value !== null && value !== undefined && value !== '') {
            doctor[field] = value;
        }
    }

    // Never store a password supplied through a transaction.
    doctor.changedBy = caller.doctorId;

    await ctx.stub.putState(
        caller.doctorId,
        Buffer.from(JSON.stringify(doctor))
    );

    return 'Doctor profile updated successfully';
}

    

async Doctor_updatePatientDetails(
    ctx,
    patientId,
    newSymptoms,
    newDiagnosis,
    newTreatment,
    newFollowUp,
    updatedBy
) {
    const caller = requireRole(ctx, ['doctor']);

    if (!caller.doctorId) {
        throw new Error('Doctor identity missing from certificate');
    }

    await getDoctorAsset(ctx, caller.doctorId);

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'doctor',
        caller.doctorId,
        'treatment',
        'clinical'
    );

    const updates = {
        symptoms: newSymptoms,
        diagnosis: newDiagnosis,
        treatment: newTreatment,
        followUp: newFollowUp
    };

    let changed = false;

    for (const [field, value] of Object.entries(updates)) {
        if (value !== null && value !== undefined && value !== '') {
            patient[field] = value;
            changed = true;
        }
    }

    if (!changed) {
        return 'No clinical information was changed';
    }

    patient.changedBy = caller.doctorId;

    await ctx.stub.putState(
        patientId,
        Buffer.from(JSON.stringify(patient))
    );

    return 'Patient clinical information updated successfully';
}


//ADMIN contract

    


async Admin_createPatient(
    ctx, patientId, emailId, firstName, lastName,
    age, phoneNumber
) {
    requireRole(ctx, ['admin']);

    if (await assetExists(ctx, patientId, 'patient')) {
        throw new Error(`Patient ${patientId} already exists`);
    }

    const patient = {
        docType: 'patient',
        emailId,
        firstName,
        lastName,
        age,
        phoneNumber,
        createdAt: getTransactionTimestamp(ctx)
    };

    await ctx.stub.putState(
        patientId,
        Buffer.from(JSON.stringify(patient))
    );

    return 'Patient created successfully';
}

async Admin_createDoctor(
    ctx, doctorId, emailId, firstName, lastName, age, phoneNumber, Fields
) {
    requireRole(ctx, ['admin']);

    if (await assetExists(ctx, doctorId, 'doctor')) {
        throw new Error(`Doctor ${doctorId} already exists`);
    }

    const doctor = {
        docType: 'doctor',
        emailId,
        firstName,
        lastName,
        age,
        phoneNumber,
        Fields,
        createdAt: getTransactionTimestamp(ctx)
    };

    await ctx.stub.putState(
        doctorId,
        Buffer.from(JSON.stringify(doctor))
    );

    return 'Doctor created successfully';
}

async Admin_readPatient(ctx, patientId) {
    requireRole(ctx, ['admin']);

    const patient = await getPatientAsset(ctx, patientId);

    return removeCredentials(patient);
}

async Admin_readDoctor(ctx, doctorId) {
    requireRole(ctx, ['admin']);

    const doctor = await getDoctorAsset(ctx, doctorId);

    return removeCredentials(doctor);
}

async Admin_deletePatient(ctx, patientId) {
    requireRole(ctx, ['admin']);

    const patient = await getAsset(
        ctx,
        patientId,
        'patient'
    );

    if (patient.status === 'INACTIVE') {
        throw new Error('Patient is already inactive');
    }

    patient.status = 'INACTIVE';
    patient.deactivatedAt = getTransactionTimestamp(ctx);

    await ctx.stub.putState(
        patientId,
        Buffer.from(JSON.stringify(patient))
    );

    return 'Patient deactivated successfully';
}
    
async Admin_deleteDoctor(ctx, doctorId) {
    requireRole(ctx, ['admin']);
        
    const doctor = await getAsset(ctx, doctorId, 'doctor')

    if (doctor.status === 'INACTIVE') {
        throw new Error('Doctor is already inactive');
    }

    doctor.status = 'INACTIVE';
    doctor.deactivatedAt = getTransactionTimestamp(ctx);

    await ctx.stub.putState(
        doctorId,
        Buffer.from(JSON.stringify(doctor))
    );

    return 'Doctor deactivated successfully';   
   
}


async Admin_queryPatients(ctx, pageSize, bookmark) {
    requireRole(ctx, ['admin']);

    return queryPatientsPage(
        ctx,
        {},
        pageSize,
        bookmark
    );
}

async Admin_queryPatientsByFirstName(
    ctx, firstName, pageSize, bookmark
) {
    requireRole(ctx, ['admin']);

    return queryPatientsPage(
        ctx,
        { firstName },
        pageSize,
        bookmark
    );
}

async Admin_queryPatientsByLastName(
    ctx, lastName, pageSize, bookmark
) {
    requireRole(ctx, ['admin']);

    return queryPatientsPage(
        ctx,
        { lastName },
        pageSize,
        bookmark
    );
}


async getPatientHistory(ctx, patientId) {
    const caller = getCallerAttributes(ctx);

    if (caller.role === 'patient') {
        requirePatientOwner(ctx, patientId);
    } else {
        requireRole(ctx, ['admin']);
    }

    const iterator = await ctx.stub.getHistoryForKey(patientId);
    const history = [];

    try {
        while (true) {
            const result = await iterator.next();

            if (result.value && result.value.value) {
                const record = JSON.parse(
                    result.value.value.toString()
                );

                history.push({
                    txId: result.value.txId,
                    timestamp: result.value.timestamp,
                    record: removeCredentials(record)
                });
            }

            if (result.done) {
                break;
            }
        }
    } finally {
        await iterator.close();
    }

    return history;
}



//Insurance Contract    
async Ins_ReadPatients(ctx, patientId, insuranceId) {
    const caller = requireOrganizationIdentity(
        ctx, 'insurance', insuranceId
    );

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'insurance',
        caller.insuranceId,
        'claims',
        'insurance'
    );

    return {
        patientId,
        firstName: patient.firstName,
        lastName: patient.lastName,
        age: patient.age,
        diagnosis: patient.diagnosis,
        treatment: patient.treatment
    };
}
    
 //added hospital functions   Admin_createHospital


    async hospital_ReadPatients(ctx, patientId, hospitalId) {
    const caller = requireOrganizationIdentity(
        ctx, 'hospital', hospitalId
    );

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'hospital',
        caller.hospitalId,
        'care-coordination',
        'clinical'
    );

    return {
        patientId,
        firstName: patient.firstName,
        lastName: patient.lastName,
        age: patient.age,
        bloodGroup: patient.bloodGroup,
        allergies: patient.allergies,
        treatment: patient.treatment
    };
}



async Patient_grantAccessTohospital(
    ctx, patientId, hospitalId, purpose, categoriesJson, expiresAt
) {
    return this.Patient_grantConsent(
        ctx,
        patientId,
        'hospital',
        hospitalId,
        purpose,
        categoriesJson,
        expiresAt
    );
}

async Patient_revokeAccessFromhospital(
    ctx, patientId, hospitalId, consentId
) {
    return this.Patient_revokeConsent(
        ctx,
        patientId,
        'hospital',
        hospitalId,
        consentId
    );
}

     
async Admin_createHospital(
    ctx,
    hospitalId,
    Name,
    phoneNumber,
    address,
    emailId,
    employeescount
) {
    requireRole(ctx, ['admin']);

    if (await assetExists(ctx, hospitalId, 'hospital')) {
        throw new Error(`Hospital ${hospitalId} already exists`);
    }

    const hospital = {
        docType: 'hospital',
        Name,
        phoneNumber,
        address,
        emailId,
        employeescount,
        createdAt: getTransactionTimestamp(ctx)
    };

    await ctx.stub.putState(
        hospitalId,
        Buffer.from(JSON.stringify(hospital))
    );

    return 'Hospital created successfully';
}


async hospital_readhospital(ctx, hospitalId) {
    const caller = getCallerAttributes(ctx);

    if (caller.role === 'admin') {
        requireRole(ctx, ['admin']);

        return removeCredentials(
            await getAsset(ctx, hospitalId, 'hospital')
        );
    }

    requireOrganizationIdentity(ctx, 'hospital', hospitalId);

    return removeCredentials(
        await getAsset(ctx, hospitalId, 'hospital')
    );
}

//Pharmacy contract

async Pharma_ReadPatients(ctx, patientId, pharmacyId) {
    const caller = requireOrganizationIdentity(
        ctx, 'pharmacy', pharmacyId
    );

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'pharmacy',
        caller.pharmacyId,
        'dispensing',
        'medication'
    );

    return {
        patientId,
        firstName: patient.firstName,
        lastName: patient.lastName,
        allergies: patient.allergies,
        treatment: patient.treatment
    };
}


//Primary Health Centre 

async PHC_addVaccinationdetails(
    ctx, patientId, date, vacId, vacname, dose, PHCId
) {
    const caller = requireOrganizationIdentity(
        ctx, 'phc', PHCId
    );

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'phc',
        caller.phcId,
        'vaccination',
        'vaccination'
    );

    if (!vacId || !vacname || !date) {
        throw new Error('Vaccination ID, name and date are required');
    }

    if (!Array.isArray(patient.vaccineDetails)) {
        patient.vaccineDetails = [];
    }

    const alreadyExists = patient.vaccineDetails.some(
        item => item['vaccine Id'] === vacId
    );

    if (alreadyExists) {
        throw new Error('This vaccination record already exists');
    }

    patient.vaccineDetails.push({
        'vaccine Id': vacId,
        'vaccine date': date,
        'vaccine name': vacname,
        'Dose details': dose
    });

    patient.changedBy = caller.phcId;

    await ctx.stub.putState(
        patientId,
        Buffer.from(JSON.stringify(patient))
    );

    return 'Vaccination details added successfully';
}

async PHC_ReadPatients(ctx, patientId, phcId) {
    const caller = requireOrganizationIdentity(
        ctx, 'phc', phcId
    );

    const patient = await getPatientAsset(ctx, patientId);

    await findActiveConsent(
        ctx,
        patientId,
        'phc',
        caller.phcId,
        'vaccination',
        'vaccination'
    );

    return {
        patientId,
        firstName: patient.firstName,
        lastName: patient.lastName,
        age: patient.age,
        bloodGroup: patient.bloodGroup,
        vaccineDetails: patient.vaccineDetails || []
    };
}

module.exports = PatientContract;
