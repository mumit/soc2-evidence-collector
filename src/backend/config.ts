import { readFileSync, existsSync } from 'fs';
import yaml from 'js-yaml';

export interface Config {
  github?: { token: string; org: string; lookback_days: number };
  aws?: { region: string; lookback_days: number };
  terraform?: { state_paths: string[] };
  output?: { dir: string };
}

/**
 * Load config from a YAML or JSON file, then apply environment variable
 * overrides. CLI flag overrides are applied by the caller after this returns.
 *
 * Priority (highest to lowest): CLI flags > env vars > config file > defaults.
 */
export function loadConfig(configPath?: string): Config {
  let fileConfig: Config = {};

  if (configPath) {
    if (!existsSync(configPath)) {
      throw new Error(`Config file not found: ${configPath}`);
    }
    const raw = readFileSync(configPath, 'utf-8');
    fileConfig = (
      configPath.endsWith('.json') ? JSON.parse(raw) : yaml.load(raw)
    ) as Config;
  }

  const githubToken = process.env['GITHUB_TOKEN'] ?? fileConfig.github?.token;
  const githubOrg = process.env['GITHUB_ORG'] ?? fileConfig.github?.org;
  const awsRegion =
    process.env['AWS_DEFAULT_REGION'] ?? fileConfig.aws?.region ?? 'us-east-1';

  const resolved: Config = {
    ...fileConfig,
    aws: {
      region: awsRegion,
      lookback_days: fileConfig.aws?.lookback_days ?? 90,
    },
  };

  if (githubToken || githubOrg) {
    resolved.github = {
      token: githubToken ?? '',
      org: githubOrg ?? '',
      lookback_days: fileConfig.github?.lookback_days ?? 90,
    };
  }

  return resolved;
}
