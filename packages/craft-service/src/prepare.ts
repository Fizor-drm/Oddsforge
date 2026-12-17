import { limitsOf } from '../../engine/src/item.ts';
import { withRunes } from '../../engine/src/runes.ts';
import type { ItemBase, PatchData } from '../../engine/src/types.ts';
import { essenceLevelOf, stepAvailable, type CurrencyPolicy, type Prices } from '../../optimizer/src/cost.ts';
import { withEssenceTwins } from '../../optimizer/src/essenceTwins.ts';
import type { TierTarget } from '../../optimizer/src/optimize.ts';

/** An essence level must be priced and not excluded by the player. */
export function buyable(prices: Prices, policy: CurrencyPolicy | undefined): (modId: string, tierName: string) => boolean {
  return (modId, tierName) => stepAvailable(prices, policy, { currency: 'essence', add: modId, essenceLevel: essenceLevelOf(tierName) });
}

/** From white, apply socketed runes before checking room for essence alternatives at the Magic stage. */
export function prepareOptimize(
  data: PatchData, prices: Prices, baseId: string, level: number, targets: readonly TierTarget[],
  opts: { readonly runes?: readonly string[]; readonly policy?: CurrencyPolicy } = {},
): { base: ItemBase; tiers: TierTarget[] } {
  const raw = data.bases.get(baseId);
  if (!raw) throw new Error(`Unknown base: ${baseId}`);
  const base = withRunes(raw, opts.runes ?? []);
  const tiers = withEssenceTwins(data, base, targets, level, limitsOf(base).crafted, buyable(prices, opts.policy));
  return { base, tiers };
}
