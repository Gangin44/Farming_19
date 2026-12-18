\set ON_ERROR_STOP on
begin;
\ir migrations/0001_core.sql
\ir migrations/0002_relations.sql
\ir migrations/0003_access.sql
\ir migrations/0004_transactions.sql
\ir migrations/0005_accounting.sql
\ir migrations/0006_members.sql
\ir migrations/0007_catalog.sql
\ir migrations/0008_search.sql
\ir migrations/0009_ai_budget.sql
\ir migrations/0010_learning.sql
\ir migrations/0011_matching.sql
\ir migrations/0012_classroom.sql
\ir migrations/0013_social.sql
\ir migrations/0014_operations.sql
\ir migrations/0015_room_members.sql
\ir migrations/0016_funding_references.sql
commit;
