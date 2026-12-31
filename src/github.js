import { validateBackup } from './core.js?v=4';

const REPOSITORY = 'LiqianYOUY/sprout-garden-data';
const API = 'https://api.github.com/repos/' + REPOSITORY;
const FILE = '/contents/garden.json';
const BRANCH = 'main';
const MAX_BYTES = 60 * 1024 * 1024;
const validSHA = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

function problem(code, message) {
  return Object.assign(new Error(message), { code });
}

const conflict = () => problem('CONFLICT', 'GitHub 上的记录已更新，请重新读取。');
const invalid = () => problem('INVALID', '请检查 GitHub 上的花园备份。');

export function cleanGarden(state) {
  const copy = structuredClone(state);
  delete copy.settings.location;
  for (const plant of copy.plants) delete plant.location;
  for (const entry of copy.entries) delete entry.city;
  return copy;
}

// Never follow an API-supplied URL or forward authorization on a redirect.
async function request(token, path, format = '', body) {
  const headers = {
    Accept: 'application/vnd.github' + (format ? '.' + format : '') + '+json',
    Authorization: 'Bearer ' + token,
  };
  if (body) headers['Content-Type'] = 'application/json';
  const signal = AbortSignal.timeout(path ? 120_000 : 15_000);
  let response;
  try {
    response = await fetch(API + path, {
      method: body ? 'PUT' : 'GET', headers, body, signal,
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    });
  } catch {
    if (signal.aborted) throw problem('TIMEOUT', '连接 GitHub 超时，请稍后重试。');
    throw problem('NETWORK', '无法连接 GitHub，请检查网络。');
  }
  if ([401, 403, 404].includes(response.status)) {
    throw problem('AUTH', '请检查 GitHub 令牌和仓库权限。');
  }
  if ([409, 422].includes(response.status)) throw conflict();
  if (!response.ok) throw problem('HTTP', 'GitHub 请求失败，请稍后重试。');
  try {
    return format === 'raw' ? new Uint8Array(await response.arrayBuffer()) : await response.json();
  } catch {
    if (signal.aborted) throw problem('TIMEOUT', '读取 GitHub 响应超时，请稍后重试。');
    throw invalid();
  }
}

async function verifyPrivate(token) {
  if (typeof token !== 'string' || !/^github_pat_[A-Za-z0-9_]+$/.test(token)) {
    throw problem('AUTH', '请输入 GitHub 细粒度令牌。');
  }
  const repo = await request(token, '');
  if (repo?.private !== true || repo.full_name !== REPOSITORY) {
    throw problem('PRIVACY', '请确认数据仓库名称和私有设置。');
  }
}

export async function readGarden(token) {
  await verifyPrivate(token);
  const file = await request(token, FILE + '?ref=' + BRANCH, 'object');
  if (file?.type !== 'file' || !validSHA(file.sha) || !Number.isInteger(file.size) || file.size < 1) {
    throw invalid();
  }
  if (file.size > MAX_BYTES) throw problem('SIZE', '花园备份超过 60 MiB。');
  let bytes;
  if (file.size > 1024 * 1024 || file.encoding === 'none') {
    // Fetch the immutable blob from the same revision, even if main has since moved.
    bytes = await request(token, '/git/blobs/' + file.sha, 'raw');
  } else {
    if (file.encoding !== 'base64' || typeof file.content !== 'string') throw invalid();
    try {
      bytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0));
    } catch {
      throw invalid();
    }
  }
  if (bytes.byteLength !== file.size) throw invalid();
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { state: validateBackup(cleanGarden(JSON.parse(text))), sha: file.sha };
  } catch {
    // Validation errors can include arbitrary field names from the remote file.
    throw invalid();
  }
}

function base64(bytes) {
  // Chunks must end on a three-byte boundary to avoid padding within the string.
  const chunks = [];
  const size = 3 * 8192;
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(start, start + size))));
  }
  return chunks.join('');
}

export async function writeGarden(token, state, sha) {
  if (!validSHA(sha)) throw conflict();
  let backup;
  try {
    backup = cleanGarden(validateBackup(state));
  } catch {
    throw problem('INVALID', '请检查本地花园数据。');
  }
  const bytes = new TextEncoder().encode(JSON.stringify(backup, null, 2));
  const body = JSON.stringify({
    branch: BRANCH, message: 'Update garden journal', content: base64(bytes), sha,
  });
  await verifyPrivate(token);
  const result = await request(token, FILE, '', body);
  if (!validSHA(result?.content?.sha)) throw invalid();
  return { sha: result.content.sha };
}

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}

// Independent imports generate fresh IDs and timestamps. Match plants by their
// order, keeping each journal entry tied to the same plant (even for namesakes).
export function equivalentGarden(local, remote) {
  if (!local || !remote || local.version !== remote.version ||
      local.plants.length !== remote.plants.length || local.entries.length !== remote.entries.length) return false;
  const a = cleanGarden(local);
  const b = cleanGarden(remote);
  if (!sameValue(a.settings, b.settings)) return false;
  const ids = new Map([['', '']]);
  for (let i = 0; i < a.plants.length; i++) {
    const { id: leftID, createdAt: leftTime, ...left } = a.plants[i];
    const { id: rightID, createdAt: rightTime, ...right } = b.plants[i];
    if (!sameValue(left, right)) return false;
    ids.set(leftID, rightID);
  }
  return a.entries.every(({ id, createdAt, plantId, ...left }, i) => {
    const { id: otherId, createdAt: otherTime, plantId: otherPlant, ...right } = b.entries[i];
    return ids.has(plantId) && ids.get(plantId) === otherPlant && sameValue(left, right);
  });
}
