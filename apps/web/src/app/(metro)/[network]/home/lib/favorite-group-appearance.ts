// Listas fechadas do que a pessoa pode escolher para um grupo. Os desenhos e as cores estão na interface.

export const FAVORITE_GROUP_ICONS = [
  { id: "star", label: "Estrela" },
  { id: "home", label: "Casa" },
  { id: "work", label: "Trabalho" },
  { id: "school", label: "Escola" },
  { id: "gym", label: "Ginásio" },
  { id: "shopping", label: "Compras" },
  { id: "family", label: "Família" },
  { id: "leisure", label: "Lazer" },
] as const;

export const FAVORITE_GROUP_COLORS = [
  { id: "pink", label: "Rosa" },
  { id: "petrol", label: "Petróleo" },
  { id: "brown", label: "Castanho" },
  { id: "plum", label: "Ameixa" },
  { id: "slate", label: "Ardósia" },
] as const;

export type FavoriteGroupIconId = (typeof FAVORITE_GROUP_ICONS)[number]["id"];
export type FavoriteGroupColorId = (typeof FAVORITE_GROUP_COLORS)[number]["id"];

export const DEFAULT_FAVORITE_GROUP_ICON: FavoriteGroupIconId = "star";

export function parseFavoriteGroupIcon(storedIcon: unknown): FavoriteGroupIconId | undefined {
  return FAVORITE_GROUP_ICONS.find((icon) => icon.id === storedIcon)?.id;
}

export function parseFavoriteGroupColor(storedColor: unknown): FavoriteGroupColorId | undefined {
  return FAVORITE_GROUP_COLORS.find((color) => color.id === storedColor)?.id;
}
