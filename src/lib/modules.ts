/** Indica si un módulo está activo para la empresa actual. Por defecto, apagado. */
export function moduleEnabled(
  modules: Array<{ enabled: boolean; modules?: { code: string } | null }>,
  code: string
): boolean {
  const config = modules.find((item) => item.modules?.code === code);
  return config ? config.enabled : false;
}