import { readFileSync } from 'fs';
import { join } from 'path';
import type { ControlStatus, RunMeta, SourceType, CCControl } from '../types';

const MAPPING_DIR = join(__dirname, '..', 'mapping');

interface CCControlEntry extends CCControl {
  group: string;
}

/**
 * Generate a Markdown SOC 2 evidence gap report.
 * Returns the full Markdown string — the caller writes it to disk.
 *
 * Per design-spec §1 and ADR-0005: INSUFFICIENT is annotated differently for
 * manual_only controls, zero-evidence controls, and failed-collector controls.
 */
export function generate(
  controlStatuses: Map<string, ControlStatus>,
  meta: RunMeta,
  sourcesFailed: SourceType[]
): string {
  const controls = JSON.parse(
    readFileSync(join(MAPPING_DIR, 'cc-controls.json'), 'utf-8')
  ) as CCControlEntry[];

  // Group controls by CC group
  const groups = new Map<string, CCControlEntry[]>();
  for (const control of controls) {
    const g = groups.get(control.group) ?? [];
    g.push(control);
    groups.set(control.group, g);
  }

  const failedSourceSet = new Set(sourcesFailed);

  const lines: string[] = [];

  // Header
  lines.push('# SOC 2 Evidence Collection Report', '');
  lines.push(`**Run ID:** ${meta.run_id}  `);
  lines.push(`**Date:** ${meta.started_at}  `);
  lines.push(`**CLI Version:** ${meta.cli_version}  `);
  lines.push('');

  // Summary table
  lines.push('## Summary', '');
  lines.push('| Status | Count |');
  lines.push('|--------|-------|');
  lines.push(`| PASS | ${meta.controls_pass} |`);
  lines.push(`| PARTIAL | ${meta.controls_partial} |`);
  lines.push(`| INSUFFICIENT | ${meta.controls_insufficient} |`);
  lines.push('');

  // Collection errors section
  if (sourcesFailed.length > 0) {
    lines.push('## Collection Errors', '');
    lines.push(
      'The following sources failed and may affect control status:'
    );
    for (const src of sourcesFailed) {
      lines.push(`- ${src}`);
    }
    lines.push('');
  }

  // One section per CC group
  const groupNames: Record<string, string> = {
    CC1: 'Control Environment',
    CC2: 'Communication and Information',
    CC3: 'Risk Assessment',
    CC4: 'Monitoring Activities',
    CC5: 'Control Activities',
    CC6: 'Logical and Physical Access Controls',
    CC7: 'System Operations',
    CC8: 'Change Management',
    CC9: 'Risk Mitigation',
  };

  for (const [group, groupControls] of groups) {
    const groupLabel = groupNames[group] ?? group;
    lines.push(`## ${group} — ${groupLabel}`, '');

    for (const control of groupControls) {
      const cs = controlStatuses.get(control.id);

      lines.push(`### ${control.id} — ${control.description}`);

      if (!cs) {
        lines.push('**Status:** INSUFFICIENT — No status computed');
        lines.push('');
        continue;
      }

      switch (cs.status) {
        case 'PASS':
          lines.push(
            `**Status:** PASS (${cs.evidence_count} evidence records)`
          );
          break;

        case 'PARTIAL': {
          lines.push('**Status:** PARTIAL');
          if (cs.findings.length > 0) {
            lines.push('**Findings:**');
            for (const f of cs.findings) {
              lines.push(`- ${f.description}`);
            }
          }
          if (cs.missing_evidence_types.length > 0) {
            lines.push(
              `**Missing evidence types:** ${cs.missing_evidence_types.join(', ')}`
            );
          }
          // Note any failed sources that affect this control
          const relevantFailed = sourcesFailed.filter((src) =>
            failedSourceSet.has(src)
          );
          if (relevantFailed.length > 0) {
            lines.push(
              `**Collector failed:** ${relevantFailed.join(', ')} — some evidence may be missing`
            );
          }
          break;
        }

        case 'INSUFFICIENT': {
          // Distinguish sub-cases per ADR-0005
          const isManual =
            cs.findings.length === 1 &&
            cs.findings[0].description.startsWith('Manual evidence required');

          if (isManual) {
            lines.push(
              '**Status:** INSUFFICIENT — Manual evidence required'
            );
          } else if (cs.evidence_count === 0 && sourcesFailed.length > 0) {
            // Check whether any failed source could have provided evidence
            lines.push(
              `**Status:** INSUFFICIENT — Collector failed: ${sourcesFailed.join(', ')}`
            );
          } else {
            lines.push(
              '**Status:** INSUFFICIENT — No evidence collected'
            );
          }
          break;
        }
      }

      lines.push('');
    }
  }

  return lines.join('\n');
}
