export interface InventoryCategory {
  name: string;
  chipset: string;
  manufacturers: string[];
  description: string;
  badgeList: string[];
  brandImages: string[];
  startPrice: number;
  priceFrequency: string;
  ctaButtonLabel: string;
  ctaButtonHref: string;
  hasPreorder: boolean;
  hasOnDemand: boolean;
  hasReserve: boolean;
  hasCluster: boolean;
}
