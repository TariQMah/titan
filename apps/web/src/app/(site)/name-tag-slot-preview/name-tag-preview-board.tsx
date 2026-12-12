"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { SlotTile } from "@/components/flair/look-tiles";
import { INVENTORY_KEY } from "@/components/inventory/hooks";
import {
	LOADOUT_KEY,
	LoadoutManager,
} from "@/components/inventory/loadout-manager";
import { NameCard } from "@/components/name-tags/name-card";
import type { SampleState } from "@/components/name-tags/sample-name-tags";
import {
	SAMPLE_LOADOUT,
	SAMPLE_ME,
	SAMPLE_OPTIONS,
	sampleNameTags,
} from "@/components/name-tags/sample-name-tags";
import type { NameSlot, NameSlots } from "@/components/name-tags/types";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

/** The other slots of the "Name" group, as stand-ins. */
function DyeSlots() {
	return ["Name Dye", "Chat Dye"].map((label) => (
		<SlotTile
			ariaLabel={`${label} (empty)`}
			key={label}
			label={label}
			onClick={() => toast.info(`${label} is not part of this preview.`)}
		>
			<PlusIcon className="text-muted-foreground size-5" />
		</SlotTile>
	));
}

/* The picker is a dialog loaded on first open, as on the real page. */
const NameTagPicker = dynamic(
	() =>
		import("@/components/name-tags/name-tag-picker").then(
			(m) => m.NameTagPicker
		),
	{ ssr: false }
);

/**
 * The name card and its picker on sample data: picking, moving a tag between
 * the slots, unequipping and saving all work, with a short fake wait.
 * `save-fails` never saves.
 */
export function NameTagSampleBoard({ state }: { state: SampleState }) {
	const sample = sampleNameTags(state);
	const [slots, setSlots] = useState<NameSlots>(sample.slots);
	const [picking, setPicking] = useState<NameSlot | null>(null);
	const [owned, setOwned] = useState<InventoryRow[]>();
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	const shared = {
		hasBackSlot: sample.hasBackSlot,
		prefix: sample.prefix,
		preset: 0,
		self: sample.self,
		slots,
	};
	return (
		<div className="grid gap-4 md:grid-cols-2">
			<NameCard
				activePreset={0}
				onPick={(slot) => {
					setSaveError(null);
					setPicking(slot);
					// The player's tags load when the picker opens.
					setTimeout(() => setOwned(sample.owned), 300);
				}}
				{...shared}
			>
				<DyeSlots />
			</NameCard>
			{pickerMounted ? (
				<NameTagPicker
					onClose={() => setPicking(null)}
					onSave={(next) => {
						setSaving(true);
						setSaveError(null);
						setTimeout(() => {
							setSaving(false);
							if (state === "save-fails") {
								setSaveError("The server did not answer. Try again.");
								return;
							}
							setSlots(next);
							setPicking(null);
						}, 500);
					}}
					owned={owned}
					saveError={saveError}
					saving={saving}
					slot={picking}
					{...shared}
				/>
			) : null}
		</div>
	);
}

/**
 * The real `LoadoutManager` on seeded queries: how the card sits among the
 * page's other groups. There is no API here, so Save shows the failed state.
 */
export function NameTagLiveBoard() {
	const queryClient = useQueryClient();
	useState(() => {
		const seeded = { retry: false, staleTime: Number.POSITIVE_INFINITY };
		const options = [...INVENTORY_KEY, "loadout-options", "Name Tag"];
		queryClient.setQueryDefaults(LOADOUT_KEY, seeded);
		queryClient.setQueryDefaults(options, seeded);
		queryClient.setQueryData(LOADOUT_KEY, SAMPLE_LOADOUT);
		queryClient.setQueryData(options, SAMPLE_OPTIONS);
		queryClient.setQueryData(ME_QUERY_KEY, SAMPLE_ME);
		return null;
	});
	return <LoadoutManager />;
}
