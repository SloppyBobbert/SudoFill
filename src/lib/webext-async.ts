import { getWebExtensionApi } from './webext';

type PromiseLikeApi = Record<string, unknown>;

export async function callWebExtensionApi<T>(
  namespace: keyof Pick<typeof chrome, 'runtime' | 'tabs' | 'storage' | 'alarms' | 'windows'>,
  methodPath: string,
  ...args: unknown[]
): Promise<T> {
  const api = getWebExtensionApi()?.[namespace] as unknown as PromiseLikeApi | undefined;
  const segments = methodPath.split('.').filter(Boolean);

  let parent: unknown = api;
  for (let index = 0; index < segments.length - 1; index += 1) {
    if (!parent || typeof parent !== 'object') {
      parent = undefined;
      break;
    }
    parent = (parent as PromiseLikeApi)[segments[index]];
  }

  const methodName = segments.at(-1);
  const method =
    methodName && parent && typeof parent === 'object'
      ? (parent as PromiseLikeApi)[methodName]
      : undefined;

  if (typeof method !== 'function') {
    throw new Error(`WebExtension API ${namespace}.${methodPath} is unavailable`);
  }

  const result = (method as (...callArgs: unknown[]) => unknown).apply(parent, args);
  return Promise.resolve(result) as Promise<T>;
}
