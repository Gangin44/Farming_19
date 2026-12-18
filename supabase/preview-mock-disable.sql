-- Immediately invalidate all previous Preview keys and simulated checks.
-- The original PortOne checks, accounts, permissions and consent records remain.
begin;
delete from eeon_internal.preview_mock_config;
delete from eeon_internal.preview_mock_checks;
commit;
