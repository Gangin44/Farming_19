\set ON_ERROR_STOP on
begin;
\ir migrations/0001_core.sql
\ir migrations/0002_relations.sql
\ir migrations/0003_access.sql
\ir migrations/0004_transactions.sql
\ir migrations/0005_accounting.sql
commit;