// Who runs Oruinwan, as the legal pages, Contact page and footer state it.
// One place: Razorpay checks that these match the KYC, so change them here and nowhere else.
// Keep in step with README.md (Legal) and docs/BUSINESS_MODEL.md §7.

export const LEGAL = {
    /** The business that offers Oruinwan and takes payments. */
    operator: 'Poelys',
    /** Its legal form, in words. */
    form: 'a sole proprietorship',
    proprietor: 'Thrishank Kuntimaddi',
    /** "Poelys, a sole proprietorship of Thrishank Kuntimaddi" */
    get operatorLine() { return `${this.operator}, ${this.form} of ${this.proprietor}`; },
    /** A solo developer working remotely: no public street address. */
    address: ['Remote location'],
    get addressLine() { return this.address.join(', '); },
    email: 'admin@poelys.com',
    /** Every address people may write to (and no others). */
    emails: ['admin@poelys.com', 'poelysproducts@gmail.com'],
    website: 'https://oruinwan.poelys.com',
    domain: 'oruinwan.poelys.com',
    /** Governing law and the courts that hear disputes. */
    law: 'the laws of India',
    courts: 'the courts of India',
    /** Grievance Officer (Information Technology Act, 2000 and its Rules; DPDP Act, 2023). */
    grievanceOfficer: 'Thrishank Kuntimaddi',
    /** The youngest age the sign-up allows (server/src/features/auth/signupRules.js MIN_AGE). */
    minAge: 13,
    /** Effective date of the current Terms, Privacy Policy and Refund Policy. */
    updated: 'November 30, 2026',
};

export default LEGAL;
