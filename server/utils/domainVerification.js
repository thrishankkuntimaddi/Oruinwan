const logger = require('./logger');
const { emailDomain } = require('../src/shared/utils/email');
const dns = require("dns").promises;
const crypto = require("crypto");

exports.generateDomainVerificationToken = () => {
    
    const token = crypto.randomBytes(16).toString("hex");

    
    const txtRecord = `oruinwan-verification=${token}`;

    return { token, txtRecord };
};

exports.verifyDomainTXT = async (domain, expectedToken) => {
    try {
        logger.info(`🔍 Verifying domain: ${domain}`);

        
        const records = await dns.resolveTxt(domain);

        logger.info(`📋 Found ${records.length} TXT records`);

        
        for (const record of records) {
            const txtValue = Array.isArray(record) ? record.join("") : record;
            logger.info(`   - ${txtValue}`);

            if (txtValue === `oruinwan-verification=${expectedToken}`) {
                logger.info(`✅ Domain verified successfully!`);
                return true;
            }
        }

        logger.info(`❌ Verification token not found in TXT records`);
        return false;

    } catch (err) {
        logger.error(`❌ DNS lookup failed for ${domain}:`, err.message);

        
        if (err.code === "ENOTFOUND") {
            logger.info(`   Domain not found or has no DNS records`);
        } else if (err.code === "ENODATA") {
            logger.info(`   No TXT records found for this domain`);
        }

        return false;
    }
};

exports.extractDomain = (email) => {
    return emailDomain(email);
};

exports.emailMatchesDomain = (email, companyDomain) => {
    const domain = exports.extractDomain(email);
    return domain === companyDomain.toLowerCase();
};

exports.isValidDomain = (domain) => {
    const domainRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
    return domainRegex.test(domain);
};

module.exports = exports;
