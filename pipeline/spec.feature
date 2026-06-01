# soc2-collect — Executable Specification
# Maps 1:1 to pipeline/brief.md acceptance criteria AC-1 through AC-23.
# Each scenario is tagged @AC-N; QA tests must carry the same tag.

Feature: soc2-collect CLI evidence collection and reporting

  Background:
    Given a valid soc2-collect.config.yaml with GitHub token, org name, AWS credentials, and Terraform state path
    And the output directory does not contain prior run files

  # ─── GitHub Integration ────────────────────────────────────────────────────

  @AC-1
  Scenario: Collect repository list and branch protection rules from GitHub
    Given a GitHub org with at least one repository
    And the repository has a default branch with branch protection enabled
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "branch-protection"
    And each branch-protection record's raw_data includes keys "required_approving_review_count", "dismiss_stale_reviews", "require_status_checks_to_pass", and "enforce_admins"
    And the record's source is "github"
    And the record's control_ids includes "CC8.1"

  @AC-2
  Scenario: Collect PR code-review requirements evidence
    Given a GitHub repository with required PR reviewers configured
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "pr-review-requirements"
    And each pr-review-requirements record's raw_data includes "required_approving_review_count", "require_code_owner_reviews", and "allow_force_pushes"
    And the record's control_ids includes "CC8.1"

  @AC-3
  Scenario: Collect GitHub Actions workflow run history
    Given a GitHub repository with at least one completed workflow run in the last 90 days
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "github-workflow-runs"
    And each github-workflow-runs record's raw_data includes "workflow_name", "status", "event", and "actor"
    And the record's control_ids includes "CC8.1"

  @AC-4
  Scenario: Collect GitHub org membership and access configuration
    Given a GitHub org with at least one member and at least one outside collaborator
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "github-org-members"
    And each record's raw_data includes "login", "role", and "type" for each member
    And the record's control_ids includes "CC6.1"

  # ─── AWS Integration ───────────────────────────────────────────────────────

  @AC-5
  Scenario: Collect AWS CloudTrail access-change events
    Given an AWS account with CloudTrail enabled and events in the last 90 days
    And the events include at least one of: CreateUser, DeleteUser, AttachUserPolicy, DetachUserPolicy, CreateRole, DeleteRole, ConsoleLogin
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "cloudtrail-events"
    And each cloudtrail-events record's raw_data includes "EventName", "EventTime", "Username", and "CloudTrailEvent"
    And the record's control_ids includes at least one of "CC6.2", "CC6.4", "CC7.2"

  @AC-6
  Scenario: Collect IAM users, roles, policies, MFA, access keys, and password policy
    Given an AWS account with at least one IAM user
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains records with evidence_type "iam-user-list"
    And each iam-user-list record's raw_data includes "UserName", "UserId", "MFADevices", "AccessKeys", and "AttachedPolicies"
    And evidence.json contains at least one record with evidence_type "iam-password-policy"
    And the iam-password-policy record's raw_data includes "MinimumPasswordLength" and "RequireMFA"
    And all IAM records have control_ids including "CC6.1"

  @AC-7
  Scenario: Collect AWS Config rule compliance evaluations
    Given an AWS account with at least one active AWS Config rule
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "aws-config-compliance"
    And each aws-config-compliance record's raw_data includes "ConfigRuleName", "ComplianceType", and "ResultRecordedTime"
    And ComplianceType is one of COMPLIANT, NON_COMPLIANT, or NOT_APPLICABLE
    And the record's control_ids includes "CC4.1"

  @AC-8
  Scenario: Collect S3 bucket policies and public access block settings
    Given an AWS account with at least one S3 bucket
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "s3-public-access-block"
    And each s3-public-access-block record's raw_data includes "BlockPublicAcls", "BlockPublicPolicy", "IgnorePublicAcls", and "RestrictPublicBuckets"
    And the record's control_ids includes "CC6.5"

  # ─── Terraform Integration ─────────────────────────────────────────────────

  @AC-9
  Scenario: Parse a single local Terraform state file
    Given a local .tfstate file containing at least one resource definition
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains at least one record with evidence_type "terraform-resource"
    And each terraform-resource record's raw_data includes "resource_type", "resource_name", and "attributes"
    And the raw_data does not include an "outputs" key
    And the record's control_ids includes "CC8.1"

  @AC-10
  Scenario: Recursively scan a directory for Terraform state files
    Given a directory containing two .tfstate files in different subdirectories
    And the config specifies the parent directory path under terraform.state_paths
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then evidence.json contains terraform-resource records from both state files
    And each record's raw_data includes the source file path in a "state_file" key

  # ─── Evidence Structure ────────────────────────────────────────────────────

  @AC-11
  Scenario: Every evidence record contains all required fields
    Given a completed collection run
    When I inspect evidence.json
    Then every record in the "records" array contains exactly the fields: id, source, timestamp, collected_at, control_ids, evidence_type, evidence_hash, raw_data
    And "id" is a valid UUID v4
    And "timestamp" and "collected_at" are valid ISO-8601 UTC strings
    And "evidence_hash" is a 64-character lowercase hexadecimal string
    And "control_ids" is a non-empty array of strings matching the pattern "CC[1-9]\\.[0-9]+"
    And "raw_data" is a non-null object

  @AC-12
  Scenario: evidence.json has valid meta block and passes schema validation
    Given a completed collection run
    When I inspect evidence.json
    Then the file is valid JSON
    And the top-level object has exactly two keys: "meta" and "records"
    And "meta" contains: run_id, started_at, finished_at, cli_version, schema_version, controls_evaluated, controls_pass, controls_partial, controls_insufficient, sources_attempted, sources_failed
    And evidence.json validates successfully against the bundled JSON Schema at src/engine/schema.json
    And if schema validation fails the CLI exits with code 2 and writes no output files

  # ─── Control Status Logic ──────────────────────────────────────────────────

  @AC-13
  Scenario: Control status is computed correctly based on evidence completeness
    Given evidence.json from a completed run
    And control CC6.1 has all required evidence types present: iam-user-list, iam-mfa-status, iam-password-policy
    And no iam-user-list record indicates a non-compliant finding
    And control CC6.5 has s3-public-access-block present but s3-bucket-policy absent
    And control CC2.1 has zero evidence records
    When the status engine evaluates controls
    Then CC6.1 is PASS in report.md
    And CC6.5 is PARTIAL in report.md with "missing_evidence_types" listing "s3-bucket-policy"
    And CC2.1 is INSUFFICIENT in report.md

  @AC-14
  Scenario: All 33 CC controls appear in both output files
    Given a completed collection run (even with some sources failing)
    When I inspect evidence.json and report.md
    Then evidence.json's meta.controls_evaluated equals 33
    And report.md contains a section for each of CC1 through CC9
    And every control from CC1.1 through CC9.2 appears in report.md with a status of PASS, PARTIAL, or INSUFFICIENT

  # ─── Output Files ─────────────────────────────────────────────────────────

  @AC-15
  Scenario: report.md has one section per CC control group with status and findings
    Given a completed collection run
    When I read report.md
    Then the document contains nine top-level sections: CC1, CC2, CC3, CC4, CC5, CC6, CC7, CC8, CC9
    And each section lists every control in that group with a status badge (PASS, PARTIAL, or INSUFFICIENT)
    And each PARTIAL control section includes a bulleted list of findings
    And each INSUFFICIENT control caused by a collector failure notes the failed source

  @AC-16
  Scenario: Output files are written to the specified output directory
    Given I run with "--output /tmp/test-soc2-output"
    When the CLI completes
    Then the directory /tmp/test-soc2-output/<ISO-date>/ is created
    And evidence.json exists in that directory
    And report.md exists in that directory
    And no content is written to stdout during the run

  # ─── CLI Behaviour ─────────────────────────────────────────────────────────

  @AC-17
  Scenario: CLI accepts a YAML or JSON config file and CLI flags override file values
    Given a YAML config file specifying lookback_days as 30
    And a CLI invocation with "--lookback-days 60"
    When I run "soc2-collect --config soc2-collect.config.yaml --lookback-days 60"
    Then CloudTrail and GitHub workflow evidence is collected for a 60-day window, not 30

  @AC-18
  Scenario: Failed data source produces a warning and does not abort the run
    Given a config with an invalid GitHub token and valid AWS credentials
    When I run "soc2-collect --config soc2-collect.config.yaml"
    Then the CLI writes a WARN line to stderr containing "[github]" and "collection failed"
    And evidence.json contains a record with source "collection-error" and evidence_type "collection-error"
    And evidence.json contains aws-* records collected from the valid AWS sources
    And controls that depended only on GitHub evidence are marked INSUFFICIENT or PARTIAL in report.md

  @AC-19
  Scenario: Progress messages go to stderr; no evidence content is written to stdout
    Given a complete CLI invocation
    When I capture stdout and stderr separately
    Then stderr contains at least one line matching "[INFO]" and one line matching "[WARN]" or "[INFO] run finished"
    And stdout is empty
    And evidence.json and report.md are written only to the output directory

  @AC-20
  Scenario Outline: CLI exits with the correct code based on control outcomes
    Given a run where all controls have status <outcome>
    When the CLI completes
    Then the process exit code is <code>

    Examples:
      | outcome                        | code |
      | all PASS                       | 0    |
      | at least one PARTIAL           | 1    |
      | at least one INSUFFICIENT      | 1    |
      | unreadable output directory    | 2    |
      | schema validation failure      | 2    |

  @AC-21
  Scenario: Identical inputs produce identical evidence hashes across runs
    Given two consecutive runs with the same config against the same unchanged AWS account and GitHub org
    When I compare the evidence_hash values for matching evidence_type records between run 1 and run 2
    Then every evidence_hash value in run 1 equals the corresponding evidence_hash in run 2
    And collected_at differs between runs (it reflects wall-clock fetch time)

  @AC-22
  Scenario: --dry-run validates credentials without writing output files
    Given a valid config file
    When I run "soc2-collect --config soc2-collect.config.yaml --dry-run"
    Then the CLI connects to GitHub, AWS, and Terraform and validates credentials
    And no evidence.json or report.md file is written
    And stderr contains a summary of what would be collected
    And the CLI exits with code 0 if all credentials are valid

  @AC-23
  Scenario: --controls flag restricts collection to specified controls
    Given a valid config and I run with "--controls CC6.1,CC8.1"
    When the CLI completes
    Then the CLI only invokes the collectors needed for CC6.1 and CC8.1 (iam-user-list, iam-mfa-status, iam-password-policy, branch-protection, pr-review-requirements, github-workflow-runs)
    And evidence.json contains only records with control_ids intersecting ["CC6.1", "CC8.1"]
    And report.md contains only sections for CC6 and CC8
    And meta.controls_evaluated equals 2
