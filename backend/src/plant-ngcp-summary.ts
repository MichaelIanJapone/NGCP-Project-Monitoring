import type { Prisma } from '@prisma/client';
import type { Database } from './db.js';

const substationRegion = { select: { region: { select: { regionDistrict: true } } } } as const;
export const locationSelect = {
  ratedMwacCapacityAsPerDoeFile: true,
  connectionSubstation: substationRegion,
  otcaByPlants: { select: { owner: { select: { substation: substationRegion } } } },
} satisfies Prisma.PlantSelect;
type LocationPlant = Prisma.PlantGetPayload<{ select: typeof locationSelect }>;

export const ngcpRegions = {
  NL: 'North Luzon', SL: 'South Luzon', VIS: 'Visayas', MIN: 'Mindanao',
} as const;

function regionFromDistrict(district: string) {
  const code = district.split(/\s+/)[0];
  return ngcpRegions[code as keyof typeof ngcpRegions] ?? null;
}

export function ngcpLocation(plant: LocationPlant) {
  const primary = plant.connectionSubstation?.region?.regionDistrict?.trim().toUpperCase();
  if (primary) return { region: regionFromDistrict(primary), district: primary };
  const districts = [...new Set(plant.otcaByPlants.flatMap(({ owner }) =>
    owner.substation?.region?.regionDistrict?.trim().toUpperCase() || [],
  ))];
  const regions = [...new Set(districts.map(regionFromDistrict))];
  return {
    region: regions.length === 1 ? regions[0] : null,
    district: districts.length === 1 ? districts[0] : null,
  };
}

type LocationTotals = { plantCount: number; capacityMw: number };

function addPlant(total: LocationTotals, capacity: number) {
  total.plantCount++;
  total.capacityMw += capacity;
}

export async function summarizeNgcpLocations(tx: Database, where: Prisma.PlantWhereInput) {
  const plants = await tx.plant.findMany({ where, select: locationSelect });
  const regions = new Map<string | null, LocationTotals & { districts: Map<string | null, LocationTotals> }>();
  for (const plant of plants) {
    const capacity = plant.ratedMwacCapacityAsPerDoeFile;
    const { region, district } = ngcpLocation(plant);
    const regionTotal = regions.get(region) ?? { plantCount: 0, capacityMw: 0, districts: new Map() };
    const districtTotal = regionTotal.districts.get(district) ?? { plantCount: 0, capacityMw: 0 };
    addPlant(regionTotal, capacity ?? 0);
    addPlant(districtTotal, capacity ?? 0);
    regionTotal.districts.set(district, districtTotal);
    regions.set(region, regionTotal);
  }
  const byName = ([a]: [string | null, unknown], [b]: [string | null, unknown]) =>
    a === null ? Number(b !== null) : b === null ? -1 : a.localeCompare(b, 'en-PH', { numeric: true });
  return [...Object.values(ngcpRegions), null].flatMap(region => {
    const entry = regions.get(region);
    if (!entry) return [];
    const { districts, ...total } = entry;
    return [{
      region, ...total,
      districts: [...districts].sort(byName).map(([district, subtotal]) => ({ district, ...subtotal })),
    }];
  });
}
