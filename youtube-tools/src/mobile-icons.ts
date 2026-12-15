import { read } from "./dom.ts";

type Render = (name: string) => unknown;

function dataProperties(owner: object): unknown[] {
  return Object.getOwnPropertyNames(owner).map(
    (key): unknown => Object.getOwnPropertyDescriptor(owner, key)?.value,
  );
}

function iconService(client: object): unknown {
  const factories = new Set<string>();
  const calls = /([\w$]+)\.([\w$]+)\(\)\.resolve\(\1\.[\w$]+\)/g;
  let token: unknown;
  for (const value of dataProperties(client)) {
    if (typeof value !== "function") {
      if (read(value, "name") === "ICON_MANAGER_TOKEN") {
        if (token !== undefined && token !== value) return;
        token = value;
      }
      continue;
    }
    const source = Function.prototype.toString.call(value);
    if (!source.includes(".resolve(")) continue;
    for (const match of source.matchAll(calls)) {
      const key = match[2];
      if (key !== undefined && key !== "" && Object.hasOwn(client, key))
        factories.add(key);
    }
  }
  const [key] = factories;
  if (
    token === undefined ||
    key === undefined ||
    key === "" ||
    factories.size !== 1
  )
    return;
  const registry: unknown = Object.getOwnPropertyDescriptor(client, key)?.value;
  if (typeof registry !== "function") return;
  const services: unknown = Reflect.apply(registry, client, []);
  const resolve = read(services, "resolve");
  if (typeof resolve !== "function") return;
  return Reflect.apply(resolve, services, [token]);
}

export function mobileIconRenderer(): Render | undefined {
  const client = read(unsafeWindow, "default_c3_base");
  if (client === null || typeof client !== "object") return;
  const manager = iconService(client);
  if (manager === null || typeof manager !== "object") return;
  const prototype: unknown = Object.getPrototypeOf(manager);
  if (prototype === null || typeof prototype !== "object") return;
  const methods = dataProperties(prototype).filter(
    (value) =>
      typeof value === "function" &&
      value !== manager.constructor &&
      Function.prototype.toString.call(value).includes("Icon not found"),
  );
  const [render] = methods;
  if (methods.length !== 1 || typeof render !== "function") return;
  return (iconName): unknown =>
    Reflect.apply(render, manager, [{ iconName, iconSize: 24 }]);
}
