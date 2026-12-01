import { useCallback, useEffect, useState } from "react";
import {
	listTradingKeys,
	loadTradingKey,
	sweepTradingKeys,
} from "../model/tradingKeyStore";
import type { TradingKey } from "../model/tradingKeys";

/**
 * What this browser holds of one trading key: undefined while it is read,
 * null when nothing. `reload` reads it again after a change.
 */
export function useTradingKey(address: string | null): {
	readonly key: TradingKey | null | undefined;
	readonly reload: () => void;
} {
	const [key, setKey] = useState<TradingKey | null | undefined>(undefined);
	const [turn, setTurn] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `turn` asks again
	useEffect(() => {
		if (!address) {
			setKey(null);
			return;
		}
		let gone = false;
		void loadTradingKey(address)
			.then((k) => {
				if (!gone) setKey(k);
			})
			// no storage here: nothing is held
			.catch(() => {
				if (!gone) setKey(null);
			});
		return () => {
			gone = true;
		};
	}, [address, turn]);
	const reload = useCallback(() => setTurn((t) => t + 1), []);
	return { key, reload };
}

/** Every trading key this browser holds; null while they are read. */
export function useTradingKeys(): {
	readonly keys: readonly TradingKey[] | null;
	readonly reload: () => void;
} {
	const [keys, setKeys] = useState<readonly TradingKey[] | null>(null);
	const [turn, setTurn] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `turn` asks again
	useEffect(() => {
		let gone = false;
		void listTradingKeys()
			.then((k) => {
				if (!gone) setKeys(k);
			})
			.catch(() => {
				if (!gone) setKeys([]);
			});
		return () => {
			gone = true;
		};
	}, [turn]);
	const reload = useCallback(() => setTurn((t) => t + 1), []);
	return { keys, reload };
}

/**
 * Delete the trading keys whose time is over, once as the section opens and
 * again for a proposal the hl-tools server reports cancelled.
 */
export function useSweepTradingKeys(cancelled?: string | null): void {
	useEffect(() => {
		void sweepTradingKeys(
			Date.now(),
			cancelled ? new Set([cancelled]) : undefined,
		).catch(() => undefined);
	}, [cancelled]);
}
