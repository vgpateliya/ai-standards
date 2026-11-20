import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { AppProfile, Profile } from './types.js';

export const DEP_TAGS: Record<string, string[]> = {
  express: ['backend', 'express'],
  '@nestjs/core': ['backend', 'nest'],
  fastify: ['backend', 'fastify'],
  next: ['next', 'react', 'frontend', 'backend'],
  nuxt: ['nuxt', 'vue', 'frontend', 'backend'],
  react: ['react', 'frontend'],
  vue: ['vue', 'frontend'],
  'react-native': ['react-native', 'frontend'],
  expo: ['expo', 'react-native', 'frontend'],
  '@prisma/client': ['prisma', 'sql'],
  mongoose: ['mongoose', 'mongodb'],
  pg: ['postgres', 'sql'],
  mysql2: ['mysql', 'sql'],
  '@supabase/supabase-js': ['supabase', 'postgres'],
  zod: ['zod'],
  '@reduxjs/toolkit': ['redux'],
  zustand: ['zustand'],
  '@tanstack/react-query': ['react-query'],
  axios: ['axios'],
  '@mui/material': ['mui'],
  tailwindcss: ['tailwind'],
  stripe: ['payments'],
  '@stripe/stripe-js': ['payments'],
  bullmq: ['queue', 'redis'],
  ioredis: ['redis'],
  redis: ['redis'],
  jsonwebtoken: ['jwt'],
  jose: ['jwt'],
  multer: ['uploads'],
  'framer-motion': ['motion'],
  motion: ['motion'],
  gsap: ['motion'],
};

const FRAMEWORKS = ['next', 'react', 'express', '@nestjs/core', 'vue', 'nuxt', '@prisma/client', 'mongoose'];
const PRISMA_PROVIDERS: Record<string, string> = {
  postgresql: 'postgres', mysql: 'mysql', sqlite: 'sqlite', mongodb: 'mongodb',
};

interface Manifest { workspaces?: unknown; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; engines?: { node?: string } }

function readManifest(file: string): Manifest {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    return data as Manifest;
  } catch (e) {
    throw new Error(`Cannot read ${file}: ${(e as Error).message}`);
  }
}

function prismaProvider(appDir: string): string | undefined {
  const file = join(appDir, 'prisma', 'schema.prisma');
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8');
  const block = /datasource\s+\w+\s*\{([^}]*)\}/.exec(text);
  const m = block && /provider\s*=\s*"([^"]+)"/.exec(block[1]);
  return m ? PRISMA_PROVIDERS[m[1]] : undefined;
}

function workspacePatterns(root: string): string[] {
  const out: string[] = [];
  const ws = readManifest(join(root, 'package.json')).workspaces;
  const list = Array.isArray(ws) ? ws : ws && typeof ws === 'object' ? (ws as { packages?: unknown }).packages : undefined;
  if (Array.isArray(list)) out.push(...list.filter((x): x is string => typeof x === 'string'));
  const pnpm = join(root, 'pnpm-workspace.yaml');
  if (existsSync(pnpm)) {
    const doc = parseYaml(readFileSync(pnpm, 'utf8')) as { packages?: unknown } | null;
    if (Array.isArray(doc?.packages)) out.push(...doc.packages.filter((x): x is string => typeof x === 'string'));
  }
  return out;
}

function expandPattern(root: string, pattern: string): string[] {
  const pat = pattern.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!pat || pat.startsWith('!') || pat.startsWith('/') || pat.split('/').includes('..')) return [];
  const segs = pat.split('/');
  const last = segs[segs.length - 1];
  if (last === '*') {
    const parent = segs.slice(0, -1);
    if (parent.some((s) => s.includes('*'))) return [];
    const base = join(root, ...parent);
    if (!existsSync(base)) return [];
    return readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.'))
      .map((e) => [...parent, e.name].join('/'));
  }
  return segs.some((s) => s.includes('*')) ? [] : [pat];
}

export function detectProfile(root: string): Profile {
  const dirs: { rel: string; abs: string }[] = [];
  if (existsSync(join(root, 'package.json'))) {
    dirs.push({ rel: '.', abs: root });
    const seen = new Set<string>();
    for (const pat of workspacePatterns(root)) {
      for (const rel of expandPattern(root, pat)) {
        if (seen.has(rel) || !existsSync(join(root, rel, 'package.json'))) continue;
        seen.add(rel);
      }
    }
    for (const rel of [...seen].sort()) dirs.push({ rel, abs: join(root, rel) });
  } else {
    const subs = readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    for (const name of subs) {
      if (existsSync(join(root, name, 'package.json'))) dirs.push({ rel: name, abs: join(root, name) });
    }
  }

  let anyTs = existsSync(join(root, 'tsconfig.json'));
  let nodeEngine: string | undefined;
  const apps: AppProfile[] = dirs.map(({ rel, abs }) => {
    const manifest = readManifest(join(abs, 'package.json'));
    const deps = { ...manifest.devDependencies, ...manifest.dependencies };
    const tags = new Set<string>();
    const frameworks: Record<string, string> = {};
    for (const [name, range] of Object.entries(deps)) {
      for (const t of DEP_TAGS[name] ?? []) tags.add(t);
      if (FRAMEWORKS.includes(name)) frameworks[name] = String(range);
    }
    const provider = prismaProvider(abs);
    if (provider) tags.add(provider);
    if ('typescript' in deps || existsSync(join(abs, 'tsconfig.json'))) anyTs = true;
    nodeEngine ??= manifest.engines?.node;
    return { path: rel, tags: [...tags].sort(), frameworks };
  });

  const language: Profile['language'] = anyTs ? 'typescript'
    : apps.length > 0 ? 'javascript'
    : existsSync(join(root, 'pyproject.toml')) || existsSync(join(root, 'requirements.txt')) ? 'python'
    : 'unknown';

  let node: string | undefined;
  const nvmrc = join(root, '.nvmrc');
  if (existsSync(nvmrc)) node = readFileSync(nvmrc, 'utf8').trim().replace(/^v/, '') || undefined;
  node ??= nodeEngine;

  const profile: Profile = { version: 1, language, apps, declared: {}, confirmed: false };
  if (node) profile.node = node;
  return profile;
}
