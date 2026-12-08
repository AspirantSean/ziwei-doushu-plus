/**
 * 起名请求 ↔ 网址参数。父母两人的出生信息复用现有的 formToSearchParams / searchParamsToForm，
 * 在键名前加 f / m 前缀区分；其余条件用短键。链接打开 = 同样条件重新起。
 */
import type { BirthFormState } from '@/components/BirthForm';
import { formToSearchParams, searchParamsToForm } from '@/lib/ziwei/share';
import type { NamingRequest, NameGender, NameStyle } from './types';

const STYLE_KEYS: NameStyle[] = ['shijing', 'tangsong', 'classics', 'modern'];

function prefixed(form: BirthFormState, prefix: string): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of formToSearchParams(form).entries()) p.set(prefix + k, v);
  return p;
}

function fromPrefix(params: URLSearchParams, prefix: string): Partial<BirthFormState> | null {
  const sub = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k.startsWith(prefix)) sub.set(k.slice(prefix.length), v);
  }
  return searchParamsToForm(sub);
}

export function namingRequestToParams(req: NamingRequest): URLSearchParams {
  const p = prefixed(req.father, 'f');
  for (const [k, v] of prefixed(req.mother, 'm').entries()) p.set(k, v);
  p.set('sn', req.surname);
  p.set('gd', req.gender === 'boy' ? 'b' : req.gender === 'girl' ? 'g' : 'u');
  if (req.dueStart) p.set('ds', req.dueStart);
  if (req.dueEnd) p.set('de', req.dueEnd);
  if (req.avoidChars) p.set('av', req.avoidChars);
  if (req.avoidHomophone) p.set('ah', '1');
  if (req.generationChar) p.set('gc', req.generationChar);
  if (req.siblingNames) p.set('sb', req.siblingNames);
  if (req.styles.length) p.set('st', req.styles.join('.'));
  if (req.nameLength === 1) p.set('nl', '1');
  if (req.useWuge) p.set('wg', '1');
  return p;
}

/** 网址参数 → 请求。父母信息不全时返回 null（当作没有带参数） */
export function paramsToNamingRequest(params: URLSearchParams): NamingRequest | null {
  const father = fromPrefix(params, 'f');
  const mother = fromPrefix(params, 'm');
  if (!father || !mother) return null;
  const gender: NameGender = params.get('gd') === 'b' ? 'boy' : params.get('gd') === 'g' ? 'girl' : 'unknown';
  const styles = (params.get('st') ?? '').split('.').filter((s): s is NameStyle => (STYLE_KEYS as string[]).includes(s));
  return {
    father: father as BirthFormState,
    mother: mother as BirthFormState,
    surname: params.get('sn') ?? '',
    gender,
    dueStart: params.get('ds') ?? undefined,
    dueEnd: params.get('de') ?? undefined,
    avoidChars: params.get('av') ?? '',
    avoidHomophone: params.get('ah') === '1',
    generationChar: params.get('gc') ?? '',
    siblingNames: params.get('sb') ?? '',
    styles,
    nameLength: params.get('nl') === '1' ? 1 : 2,
    useWuge: params.get('wg') === '1',
    exclude: [],
  };
}
