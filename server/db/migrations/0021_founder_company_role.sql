-- Company founders were stored with whatever they picked as "your role" on the sign-up form
-- ("PA", "CTO", "Admin"...) as their company_role. Text that is not a role is recognised by no
-- role check, so they lacked owner rights in their own company. company_admins is the record
-- of who owns a company: its owners get company_role 'owner', and text they picked that is
-- not a role name becomes their job title (unless they have set one since).
UPDATE users u
SET job_title = CASE
        WHEN NULLIF(u.job_title, '') IS NULL
         AND u.company_role IS NOT NULL
         AND lower(u.company_role) NOT IN ('owner', 'admin', 'manager', 'member', 'guest')
        THEN u.company_role
        ELSE u.job_title
    END,
    company_role = 'owner'
FROM company_admins a
WHERE a.user_id = u.id
  AND a.company_id = u.company_id
  AND a.role = 'owner'
  AND u.company_role IS DISTINCT FROM 'owner';
