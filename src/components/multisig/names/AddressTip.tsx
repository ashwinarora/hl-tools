import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";
import { CopyButton } from "#/components/hub/CopyButton";

/**
 * A shortened address that says itself in full on hover, with a copy button
 * in the tooltip (the pointer can move into it). Screen readers read the
 * whole address instead of the short one.
 */
export function AddressTip({
	address,
	children,
	className,
}: {
	address: string;
	/** What is shown: the short form. */
	children: ReactNode;
	className?: string;
}) {
	return (
		<Tooltip.Provider delayDuration={150}>
			<Tooltip.Root>
				<Tooltip.Trigger asChild>
					<span aria-hidden className={className}>
						{children}
					</span>
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="top"
						sideOffset={4}
						// read out as the address alone, not a second copy of the button
						aria-label={address}
						className="z-50 flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 shadow-md"
					>
						<span className="font-mono text-[11px] whitespace-nowrap text-foreground">
							{address}
						</span>
						<CopyButton value={address} size="xs" />
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
			<span className="sr-only">{address}</span>
		</Tooltip.Provider>
	);
}
