import { readFileSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import Ajv from 'ajv';
import type { EvidenceFile } from '../types';

const SCHEMA_PATH = join(__dirname, '..', 'engine', 'schema.json');

/**
 * Validates and writes evidence.json.
 * AJV is configured with allErrors=true so all validation failures are surfaced.
 * ajv-formats is loaded dynamically when available (platform dependency).
 * Without ajv-formats, date-time format keywords are silently skipped by AJV
 * (strict:false suppresses the unknown-format error); all other validations run.
 *
 * CONCERN filed in pipeline/context.md: platform must add ajv-formats to package.json.
 */
export class EvidenceWriter {
  private readonly ajv: Ajv;
  private readonly validate: ReturnType<Ajv['compile']>;

  constructor() {
    this.ajv = new Ajv({ allErrors: true, strict: false });

    // Attempt to load ajv-formats; degrade gracefully if not yet installed
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const addFormats = require('ajv-formats') as (ajv: Ajv) => void;
      addFormats(this.ajv);
    } catch {
      process.stderr.write(
        '[WARN] [output] ajv-formats not installed — date-time format validation skipped\n'
      );
    }

    const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf-8'));
    this.validate = this.ajv.compile(schema);
  }

  /**
   * Validate the evidence file against the bundled JSON Schema.
   * Throws an Error with full detail if validation fails.
   */
  validateFile(evidenceFile: EvidenceFile): void {
    const valid = this.validate(evidenceFile);
    if (!valid) {
      const errors = this.ajv.errorsText(this.validate.errors, { separator: '\n' });
      throw new Error(`Evidence file schema validation failed:\n${errors}`);
    }
    process.stderr.write(
      `[INFO] [output] schema validation passed records=${evidenceFile.records.length}\n`
    );
  }

  /**
   * Validate then write evidence.json to outputDir.
   * The directory is created if it does not exist (AC-16).
   */
  write(evidenceFile: EvidenceFile, outputDir: string): void {
    this.validateFile(evidenceFile);
    mkdirSync(outputDir, { recursive: true, mode: 0o700 });
    const outPath = join(outputDir, 'evidence.json');
    writeFileSync(outPath, JSON.stringify(evidenceFile, null, 2), 'utf-8');
    process.stderr.write(`[INFO] [output] evidence.json written to ${outPath}\n`);
  }
}
