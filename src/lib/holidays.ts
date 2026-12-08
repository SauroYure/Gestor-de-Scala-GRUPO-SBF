export interface StoreClosedHoliday {
  monthDay: string; // 'MM-DD'
  name: string;
  shortLabel: string;
}

/**
 * Únicos dias do ano em que as lojas permanecem fechadas:
 * Natal (25/12) e Ano Novo (01/01).
 * Em todos os demais dias do ano, as lojas devem abrir.
 */
export const STORE_CLOSED_HOLIDAYS: StoreClosedHoliday[] = [
  {
    monthDay: '01-01',
    name: 'Ano Novo',
    shortLabel: 'Ano Novo'
  },
  {
    monthDay: '12-25',
    name: 'Natal',
    shortLabel: 'Natal'
  }
];

export function getStoreClosedHoliday(dateStr: string): StoreClosedHoliday | null {
  if (!dateStr || dateStr.length < 10) return null;
  const monthDay = dateStr.slice(5, 10);
  return STORE_CLOSED_HOLIDAYS.find((h) => h.monthDay === monthDay) || null;
}

export function isStoreClosedHoliday(dateStr: string): boolean {
  return getStoreClosedHoliday(dateStr) !== null;
}
