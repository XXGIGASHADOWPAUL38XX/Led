import { useOfflineExports } from "@/features/offline/use-offline-exports";
import { SelectElement } from "../elements";

type Source = { asset_id: string; result_name: string };

export function OfflineResultControl({
  assetId,
  resultName,
  disabled,
  onChange,
}: {
  assetId: string;
  resultName: string;
  disabled: boolean;
  onChange: (source: Source) => void;
}) {
  const exports = useOfflineExports();
  const options = (exports.data ?? []).flatMap(({ id, metadata, results }) =>
    results.map((name) => ({
      value: JSON.stringify([id, name]),
      label: `${metadata.name} · ${name}`,
      source: { asset_id: id, result_name: name },
    })),
  );
  return (
    <>
      <SelectElement
        label="Offline result"
        value={assetId && resultName ? JSON.stringify([assetId, resultName]) : ""}
        placeholder={exports.isPending ? "Loading results…" : "Choose a saved result"}
        disabled={disabled || !options.length}
        options={options}
        onValueChange={(value) => {
          const option = options.find((item) => item.value === value);
          if (option) onChange(option.source);
        }}
      />
      {exports.error && (
        <p role="alert" className="text-destructive text-2xs">
          {exports.error.message}
        </p>
      )}
    </>
  );
}
