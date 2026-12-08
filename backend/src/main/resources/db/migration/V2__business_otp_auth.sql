--
-- Passwordless OTP auth for business owners.
-- Replaces email+password login with owner_phone + OTP verification;
-- owner_email becomes optional contact metadata and password_hash is removed.
--

ALTER TABLE business ADD COLUMN owner_phone VARCHAR(20);
ALTER TABLE business ALTER COLUMN owner_email DROP NOT NULL;
ALTER TABLE business DROP COLUMN password_hash;

CREATE UNIQUE INDEX uq_business_owner_phone
    ON business (owner_phone)
    WHERE owner_phone IS NOT NULL;
