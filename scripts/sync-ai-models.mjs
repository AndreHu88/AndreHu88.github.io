#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUTPUT_PATH = path.resolve(__dirname, '../_data/ai_models.json');

export const MODELS_DEV_URL = 'https://models.dev/api.json';
export const FX_API_URL = 'https://open.er-api.com/v6/latest/USD';
export const DEFAULT_USD_CNY = 7.2;

export const PROVIDER_SPECS = [
  {
    id: 'openai',
    sourceKey: 'openai',
    name: 'OpenAI',
    region: 'global',
    tone: 'openai',
    include: /^(gpt-|o[134](-|$)|codex)/i,
    exclude: /(realtime|audio|tts|transcribe|whisper|image|dall-e|embedding|moderation|search-preview|healthcare|chat-latest|deep-research)/i,
    maxModels: 14
  },
  {
    id: 'anthropic',
    sourceKey: 'anthropic',
    name: 'Anthropic',
    region: 'global',
    tone: 'anthropic',
    include: /^claude-/i,
    exclude: /(claude-2|claude-instant|claude-3-haiku-20240307|claude-3-sonnet|claude-3-opus)/i,
    maxModels: 12
  },
  {
    id: 'google',
    sourceKey: 'google',
    name: 'Google',
    region: 'global',
    tone: 'google',
    include: /^gemini-/i,
    exclude: /(embedding|imagen|veo|tts|live|audio|robotics|computer-use|exp-0|gemini-1\.|gemini-2\.0-flash-lite-preview)/i,
    maxModels: 12
  },
  {
    id: 'deepseek',
    sourceKey: 'deepseek',
    name: 'DeepSeek',
    region: 'cn',
    tone: 'deepseek',
    include: /^deepseek-/i,
    exclude: /(embedding|ocr)/i,
    maxModels: 8
  },
  {
    id: 'alibaba',
    sourceKey: 'alibaba',
    name: '阿里通义 Qwen',
    region: 'cn',
    tone: 'alibaba',
    include: /^(qwen|qwq|qvq)/i,
    exclude: /(embedding|rerank|asr|tts|mt-|omni-realtime|image|wanx|vl-ocr|qwen1\.5|qwen2-)/i,
    maxModels: 12
  },
  {
    id: 'zhipuai',
    sourceKey: 'zhipuai',
    name: '智谱 GLM',
    region: 'cn',
    tone: 'zhipuai',
    include: /^glm-/i,
    exclude: /(embedding|cogview|cogvideo|asr|tts|legal|glm-3|glm-4-air-0111)/i,
    maxModels: 10
  },
  {
    id: 'moonshotai',
    sourceKey: 'moonshotai',
    name: '月之暗面 Kimi',
    region: 'cn',
    tone: 'moonshotai',
    include: /^(kimi-|moonshot-)/i,
    exclude: /(embedding|moonshot-v1-8k|moonshot-v1-32k)/i,
    maxModels: 8
  },
  {
    id: 'minimax',
    sourceKey: 'minimax',
    name: 'MiniMax',
    region: 'cn',
    tone: 'minimax',
    include: /^(minimax-|abab)/i,
    exclude: /(speech|music|video|image|abab5)/i,
    maxModels: 8
  },
  {
    id: 'volcengine',
    sourceKey: 'volcengine',
    name: '字节豆包',
    region: 'cn',
    tone: 'volcengine',
    include: /^doubao-/i,
    exclude: /(embedding|seedream|seedance|vision-32k|lite-4k|pro-4k)/i,
    maxModels: 10
  },
  {
    id: 'xai',
    sourceKey: 'xai',
    name: 'xAI',
    region: 'global',
    tone: 'xai',
    include: /^grok-/i,
    exclude: /(image|grok-beta|grok-vision-beta|grok-2-1212|grok-2-vision)/i,
    maxModels: 8
  }
];

function roundPrice(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10000) / 10000;
}

export function extractTierPricing(cost) {
  if (!cost || typeof cost !== 'object') {
    return { tier_threshold: null, tier_input: null, tier_output: null };
  }

  if (Array.isArray(cost.tiers) && cost.tiers.length > 0) {
    const contextTier = cost.tiers.find(
      (item) => item && item.tier && item.tier.type === 'context' && typeof item.tier.size === 'number'
    );
    if (contextTier) {
      const tierInput = roundPrice(Number(contextTier.input));
      const tierOutput = roundPrice(Number(contextTier.output));
      if (tierInput !== null && tierOutput !== null) {
        return {
          tier_threshold: contextTier.tier.size,
          tier_input: tierInput,
          tier_output: tierOutput
        };
      }
    }
  }

  if (cost.context_over_200k && typeof cost.context_over_200k === 'object') {
    const tierInput = roundPrice(Number(cost.context_over_200k.input));
    const tierOutput = roundPrice(Number(cost.context_over_200k.output));
    if (tierInput !== null && tierOutput !== null) {
      return {
        tier_threshold: 200000,
        tier_input: tierInput,
        tier_output: tierOutput
      };
    }
  }

  return { tier_threshold: null, tier_input: null, tier_output: null };
}

export function inferRecommendations(model) {
  const tags = [];
  const blended = (model.cost.input * 3 + model.cost.output) / 4;
  if (model.capabilities.reasoning && model.capabilities.tool_call && model.context >= 128000) {
    tags.push('coding');
  }
  if (model.capabilities.tool_call && model.cost.cache_read !== null) {
    tags.push('agent');
  }
  if (model.context >= 500000) {
    tags.push('long-context');
  }
  if (blended <= 0.6) {
    tags.push('budget');
  }
  if (model.capabilities.vision || model.capabilities.audio || model.capabilities.video) {
    tags.push('multimodal');
  }
  return tags;
}

export function normalizeModelRecord(providerSpec, rawId, rawModel) {
  if (!rawModel || typeof rawModel !== 'object') return null;
  if (rawModel.status === 'deprecated' || rawModel.status === 'alpha') return null;

  const id = String(rawModel.id || rawId || '').trim();
  if (!id || id.includes('/') || id.includes(':')) return null;
  if (!providerSpec.include.test(id)) return null;
  if (providerSpec.exclude && providerSpec.exclude.test(id)) return null;

  const rawCost = rawModel.cost;
  if (!rawCost || typeof rawCost.input !== 'number' || typeof rawCost.output !== 'number') return null;
  const inputPrice = roundPrice(rawCost.input);
  const outputPrice = roundPrice(rawCost.output);
  if (inputPrice === null || outputPrice === null) return null;
  if (inputPrice === 0 && outputPrice === 0) return null;

  const context = Number(rawModel.limit && rawModel.limit.context);
  const maxOutput = Number(rawModel.limit && rawModel.limit.output) || 0;
  if (!Number.isFinite(context) || context < 16000) return null;

  const inputModalities = Array.isArray(rawModel.modalities && rawModel.modalities.input)
    ? rawModel.modalities.input
    : ['text'];
  const outputModalities = Array.isArray(rawModel.modalities && rawModel.modalities.output)
    ? rawModel.modalities.output
    : ['text'];
  if (!inputModalities.includes('text') || !outputModalities.includes('text')) return null;

  const releaseDate = typeof rawModel.release_date === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(rawModel.release_date)
    ? rawModel.release_date.slice(0, 10)
    : '';
  if (releaseDate && releaseDate < '2024-06-01') return null;

  const tier = extractTierPricing(rawCost);
  const cacheRead = typeof rawCost.cache_read === 'number' && rawCost.cache_read >= 0
    ? roundPrice(rawCost.cache_read)
    : null;
  const cacheWrite = typeof rawCost.cache_write === 'number' && rawCost.cache_write >= 0
    ? roundPrice(rawCost.cache_write)
    : null;

  const normalized = {
    key: `${providerSpec.id}/${id}`,
    anchor: `${providerSpec.id}-${id}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
    id,
    provider: providerSpec.id,
    provider_name: providerSpec.name,
    region: providerSpec.region,
    name: String(rawModel.name || id).trim(),
    release_date: releaseDate,
    knowledge: typeof rawModel.knowledge === 'string' ? rawModel.knowledge.trim() : '',
    context,
    max_output: maxOutput,
    cost: {
      input: inputPrice,
      output: outputPrice,
      cache_read: cacheRead,
      cache_write: cacheWrite,
      tier_threshold: tier.tier_threshold,
      tier_input: tier.tier_input,
      tier_output: tier.tier_output
    },
    capabilities: {
      reasoning: Boolean(rawModel.reasoning),
      tool_call: Boolean(rawModel.tool_call),
      vision: inputModalities.includes('image'),
      audio: inputModalities.includes('audio'),
      video: inputModalities.includes('video'),
      pdf: inputModalities.includes('pdf')
    },
    recommended_for: []
  };

  normalized.recommended_for = inferRecommendations(normalized);
  return normalized;
}

export function canonicalFamilyKey(modelId) {
  return String(modelId || '')
    .toLowerCase()
    .replace(/-(?:20\d{2}-?\d{2}-?\d{2}|20\d{6}|\d{6}|\d{4})$/, '')
    .replace(/-latest$/, '')
    .replace(/-preview(?:-\d+)?$/, '');
}

function isDatedSnapshot(modelId) {
  return /-(?:20\d{2}-?\d{2}-?\d{2}|20\d{6}|\d{6}|\d{4})$/.test(String(modelId || ''));
}

export function dedupeSnapshots(models) {
  const groups = new Map();
  models.forEach((model) => {
    const family = `${model.provider}::${canonicalFamilyKey(model.id)}`;
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push(model);
  });

  const selected = [];
  groups.forEach((items) => {
    if (items.length === 1) {
      selected.push(items[0]);
      return;
    }

    items.sort((a, b) => {
      const aDated = isDatedSnapshot(a.id) ? 1 : 0;
      const bDated = isDatedSnapshot(b.id) ? 1 : 0;
      if (aDated !== bDated) return aDated - bDated;
      const dateCmp = (b.release_date || '').localeCompare(a.release_date || '');
      if (dateCmp !== 0) return dateCmp;
      return a.id.length - b.id.length;
    });

    selected.push(items[0]);
  });

  return selected;
}

export function computePriceChanges(prevModels, nextModels, todayStr, prevChanges = []) {
  const prevByKey = new Map((prevModels || []).map((m) => [m.key, m]));
  const fresh = [];

  (nextModels || []).forEach((model) => {
    const prev = prevByKey.get(model.key);
    if (!prev || !prev.cost || !model.cost) return;

    const oldIn = Number(prev.cost.input);
    const newIn = Number(model.cost.input);
    const oldOut = Number(prev.cost.output);
    const newOut = Number(model.cost.output);

    const inDeltaRatio = oldIn > 0 ? Math.abs(newIn - oldIn) / oldIn : (newIn !== oldIn ? 1 : 0);
    const outDeltaRatio = oldOut > 0 ? Math.abs(newOut - oldOut) / oldOut : (newOut !== oldOut ? 1 : 0);

    if (inDeltaRatio < 0.01 && outDeltaRatio < 0.01) return;

    const oldBlend = (oldIn * 3 + oldOut) / 4;
    const newBlend = (newIn * 3 + newOut) / 4;
    const changePct = oldBlend > 0 ? Math.round(((newBlend - oldBlend) / oldBlend) * 1000) / 10 : 0;

    fresh.push({
      date: todayStr,
      key: model.key,
      anchor: model.anchor,
      name: model.name,
      provider: model.provider,
      provider_name: model.provider_name,
      old_input: oldIn,
      new_input: newIn,
      old_output: oldOut,
      new_output: newOut,
      change_pct: changePct,
      direction: newBlend <= oldBlend ? 'down' : 'up'
    });
  });

  const merged = [...fresh, ...(Array.isArray(prevChanges) ? prevChanges : [])];
  const seen = new Set();
  const deduped = [];
  for (const item of merged) {
    const sig = `${item.date}|${item.key}|${item.new_input}|${item.new_output}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    deduped.push(item);
    if (deduped.length >= 20) break;
  }
  return deduped;
}

export function shouldPersistSnapshot(prevSnapshot, nextSnapshot) {
  if (!prevSnapshot || !Array.isArray(prevSnapshot.models) || prevSnapshot.models.length === 0) {
    return { persist: true, reason: 'initial-snapshot' };
  }

  const prevModelsJson = JSON.stringify(prevSnapshot.models);
  const nextModelsJson = JSON.stringify(nextSnapshot.models);
  if (prevModelsJson !== nextModelsJson) {
    return { persist: true, reason: 'models-changed' };
  }

  const prevChangesJson = JSON.stringify(prevSnapshot.price_changes || []);
  const nextChangesJson = JSON.stringify(nextSnapshot.price_changes || []);
  if (prevChangesJson !== nextChangesJson) {
    return { persist: true, reason: 'price-changes-updated' };
  }

  const prevFx = Number(prevSnapshot.fx && prevSnapshot.fx.usd_cny);
  const nextFx = Number(nextSnapshot.fx && nextSnapshot.fx.usd_cny);
  if (prevFx > 0 && nextFx > 0 && Math.abs(nextFx - prevFx) / prevFx >= 0.005) {
    return { persist: true, reason: 'fx-shifted-over-0.5pct' };
  }

  const prevTime = Date.parse(prevSnapshot.updated_at || '');
  const nextTime = Date.parse(nextSnapshot.updated_at || '');
  if (Number.isFinite(prevTime) && Number.isFinite(nextTime)) {
    const daysElapsed = (nextTime - prevTime) / (1000 * 60 * 60 * 24);
    if (daysElapsed >= 7) {
      return { persist: true, reason: 'weekly-heartbeat' };
    }
  }

  return { persist: false, reason: 'no-material-change' };
}

export function buildSnapshot(rawCatalog, fxInfo, prevSnapshot = null, now = new Date()) {
  if (!rawCatalog || typeof rawCatalog !== 'object') {
    throw new Error('Invalid catalog payload from models.dev');
  }

  const todayStr = now.toISOString().slice(0, 10);
  const collected = [];
  const activeProviders = [];

  for (const spec of PROVIDER_SPECS) {
    const providerData = rawCatalog[spec.sourceKey];
    if (!providerData || !providerData.models || typeof providerData.models !== 'object') {
      continue;
    }

    const candidates = [];
    for (const [rawId, rawModel] of Object.entries(providerData.models)) {
      const normalized = normalizeModelRecord(spec, rawId, rawModel);
      if (normalized) candidates.push(normalized);
    }

    const deduped = dedupeSnapshots(candidates);
    deduped.sort((a, b) => {
      const dateCmp = (b.release_date || '0000-00-00').localeCompare(a.release_date || '0000-00-00');
      if (dateCmp !== 0) return dateCmp;
      return b.context - a.context || a.cost.input - b.cost.input;
    });

    const trimmed = deduped.slice(0, spec.maxModels);
    if (trimmed.length > 0) {
      activeProviders.push({
        id: spec.id,
        name: spec.name,
        region: spec.region,
        tone: spec.tone,
        count: trimmed.length
      });
      collected.push(...trimmed);
    }
  }

  if (collected.length < 30) {
    throw new Error(`Sanity check failed: expected >= 30 models, got ${collected.length}`);
  }
  if (activeProviders.length < 6) {
    throw new Error(`Sanity check failed: expected >= 6 providers, got ${activeProviders.length}`);
  }

  collected.sort((a, b) => {
    const dateCmp = (b.release_date || '0000-00-00').localeCompare(a.release_date || '0000-00-00');
    if (dateCmp !== 0) return dateCmp;
    return a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name);
  });

  const usdCny = Number(fxInfo && fxInfo.usd_cny);
  const validFx = Number.isFinite(usdCny) && usdCny > 4 && usdCny < 12
    ? Math.round(usdCny * 10000) / 10000
    : Number(prevSnapshot && prevSnapshot.fx && prevSnapshot.fx.usd_cny) || DEFAULT_USD_CNY;

  const priceChanges = computePriceChanges(
    prevSnapshot && prevSnapshot.models,
    collected,
    todayStr,
    prevSnapshot && prevSnapshot.price_changes
  );

  return {
    schema_version: 1,
    updated_at: now.toISOString(),
    source: 'models.dev',
    fx: {
      usd_cny: validFx,
      updated_at: (fxInfo && fxInfo.updated_at) || todayStr,
      source: (fxInfo && fxInfo.source) || 'open.er-api.com'
    },
    providers: activeProviders,
    models: collected,
    price_changes: priceChanges
  };
}

async function fetchJsonWithFallback(url, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'sohod-blog-ai-models-sync/1.0' }
      });
      clearTimeout(timeout);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (error) {
      lastError = error;
    }
  }

  try {
    const stdout = execFileSync(
      'curl',
      ['-fsSL', '--retry', '3', '--retry-all-errors', '--retry-delay', '1', '--max-time', '20', url],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
    return JSON.parse(stdout);
  } catch (curlError) {
    throw new Error(`Failed to fetch ${url}: ${lastError && lastError.message}; curl fallback: ${curlError.message}`);
  }
}

function readFreshFxRadarRate(now = new Date()) {
  const fxPath = path.resolve(path.dirname(DEFAULT_OUTPUT_PATH), 'fx_radar.json');
  if (!fs.existsSync(fxPath)) return null;
  try {
    const radar = JSON.parse(fs.readFileSync(fxPath, 'utf8'));
    const usd = radar && radar.currencies && radar.currencies.USD;
    const rate = Number(usd && usd.rate_cny);
    const asOf = radar && radar.as_of;
    if (!Number.isFinite(rate) || rate <= 4 || rate >= 12 || !asOf) return null;
    const ageDays = (now.getTime() - Date.parse(asOf + 'T00:00:00Z')) / 86400000;
    if (Number.isFinite(ageDays) && ageDays >= -1 && ageDays <= 4) {
      return { usd_cny: Math.round(rate * 10000) / 10000, updated_at: asOf, source: 'ECB via Frankfurter (fx_radar)' };
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchFxInfo(prevSnapshot) {
  const localRadarFx = readFreshFxRadarRate();
  if (localRadarFx) {
    return localRadarFx;
  }

  try {
    const payload = await fetchJsonWithFallback(FX_API_URL, 1);
    const rate = Number(payload && payload.rates && payload.rates.CNY);
    if (Number.isFinite(rate) && rate > 4 && rate < 12) {
      const updated = payload.time_last_update_utc
        ? new Date(payload.time_last_update_utc).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
      return { usd_cny: rate, updated_at: updated, source: 'open.er-api.com' };
    }
  } catch (error) {
    console.warn(`[sync-ai-models] FX fetch failed, using fallback: ${error.message}`);
  }

  const prevRate = Number(prevSnapshot && prevSnapshot.fx && prevSnapshot.fx.usd_cny);
  return {
    usd_cny: Number.isFinite(prevRate) && prevRate > 4 ? prevRate : DEFAULT_USD_CNY,
    updated_at: (prevSnapshot && prevSnapshot.fx && prevSnapshot.fx.updated_at) || new Date().toISOString().slice(0, 10),
    source: prevRate ? 'cached-fallback' : 'default-fallback'
  };
}

export async function runSync({ outputPath = DEFAULT_OUTPUT_PATH, force = false } = {}) {
  let prevSnapshot = null;
  if (fs.existsSync(outputPath)) {
    try {
      prevSnapshot = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch (error) {
      console.warn(`[sync-ai-models] Existing snapshot unreadable, rebuilding: ${error.message}`);
    }
  }

  const [catalog, fxInfo] = await Promise.all([
    fetchJsonWithFallback(MODELS_DEV_URL, 2),
    fetchFxInfo(prevSnapshot)
  ]);

  const nextSnapshot = buildSnapshot(catalog, fxInfo, prevSnapshot, new Date());
  const decision = force
    ? { persist: true, reason: 'forced' }
    : shouldPersistSnapshot(prevSnapshot, nextSnapshot);

  if (decision.persist) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
  }

  return {
    persisted: decision.persist,
    reason: decision.reason,
    modelCount: nextSnapshot.models.length,
    providerCount: nextSnapshot.providers.length,
    usdCny: nextSnapshot.fx.usd_cny,
    priceChangeCount: nextSnapshot.price_changes.length
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const force = process.argv.includes('--force');
  runSync({ force })
    .then((summary) => {
      console.log(
        `[sync-ai-models] persisted=${summary.persisted} reason=${summary.reason} ` +
        `models=${summary.modelCount} providers=${summary.providerCount} ` +
        `usd_cny=${summary.usdCny} price_changes=${summary.priceChangeCount}`
      );
    })
    .catch((error) => {
      console.error(`[sync-ai-models] ERROR: ${error.message}`);
      process.exitCode = 1;
    });
}
