-- A task prompt can keep multiple versions; at most one version is enabled.
alter table "prompt_templates"
  add column if not exists "enabled" boolean not null default false;

drop index if exists "prompt_templates_user_key_idx";

-- Existing single overrides were the active custom prompt before this migration.
update "prompt_templates"
  set "enabled" = true
  where "enabled" = false
    and not exists (
      select 1
      from "prompt_templates" p
      where p."user_id" = "prompt_templates"."user_id"
        and p."key" = "prompt_templates"."key"
        and p."enabled" = true
    );

create unique index if not exists "prompt_templates_user_key_version_idx"
  on "prompt_templates" ("user_id", "key", "version");
create unique index if not exists "prompt_templates_one_enabled_idx"
  on "prompt_templates" ("user_id", "key")
  where "enabled";
