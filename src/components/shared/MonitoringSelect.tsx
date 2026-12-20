import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const EMPTY_VALUE = "__aerosense_empty__";

export function MonitoringSelect({
  id,
  name,
  value,
  defaultValue = "",
  onValueChange,
  options,
  label,
  disabled = false,
  className,
  onPreviewChange,
  onOpenChange,
}: {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: { value: string; label: string }[];
  label: string;
  disabled?: boolean;
  className?: string;
  onPreviewChange?: (value: string | null) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = value !== undefined ? value : internalValue;
  const encode = (val: string) => (val === "" ? EMPTY_VALUE : val);
  const decode = (val: string) => (val === EMPTY_VALUE ? "" : val);
  const encodedValue = encode(currentValue);

  return (
    <>
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <Select
        value={encodedValue}
        onValueChange={(nextEncoded) => {
          const next = decode(nextEncoded);
          if (value === undefined) setInternalValue(next);
          onValueChange?.(next);
        }}
        disabled={disabled}
        onOpenChange={(open) => {
          onOpenChange?.(open);
          onPreviewChange?.(open ? currentValue : null);
        }}
      >
        <SelectTrigger
          id={id}
          aria-label={label}
          className={className ? `monitoring-select ${className}` : "monitoring-select"}
        >
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="monitoring-options">
          {options.map((option) => (
            <SelectItem
              key={encode(option.value)}
              value={encode(option.value)}
              onFocus={() => onPreviewChange?.(option.value)}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse") onPreviewChange?.(option.value);
              }}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
