export function withUnit(shown: string, system: string, short: string): string;
export function writers(units: { system(): string; short?: () => string; format(m: number): string }): { said: (m: number) => string; unit: (text: string) => string };
