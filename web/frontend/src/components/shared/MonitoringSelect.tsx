import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import "./monitoringSelect.css";

function ChevronDown({ size = 16, className }: { size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Check({ size = 15, className }: { size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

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
  searchable,
  searchPlaceholder = "Cari...",
  footerAction,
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
  searchable?: boolean;
  searchPlaceholder?: string;
  footerAction?: { label: string; onClick: () => void };
}) {
  const [internalValue, setInternalValue] = useState(defaultValue);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentValue = value !== undefined ? value : internalValue;
  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === currentValue) || null,
    [options, currentValue],
  );

  const showSearch = searchable === true ? options.length > 0 : searchable === false ? false : options.length >= 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!showSearch || !q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q),
    );
  }, [options, query, showSearch]);

  function updatePanelPosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    const maxW = Math.max(160, window.innerWidth - margin * 2);
    const width = Math.min(Math.max(Math.round(rect.width), 160), maxW);
    const left = Math.min(Math.max(margin, Math.round(rect.left)), window.innerWidth - width - margin);
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;

    setPanelStyle({
      position: "fixed",
      left: `${left}px`,
      right: "auto",
      width: `${width}px`,
      minWidth: "0px",
      maxWidth: `${maxW}px`,
      zIndex: 9999,
      ...(openUp
        ? {
            top: "auto",
            bottom: `${Math.round(window.innerHeight - rect.top + gap)}px`,
            maxHeight: `${Math.max(120, Math.min(280, spaceAbove - gap))}px`,
          }
        : {
            top: `${Math.round(rect.bottom + gap)}px`,
            bottom: "auto",
            maxHeight: `${Math.max(120, Math.min(280, spaceBelow - gap))}px`,
          }),
    });
  }

  function setOpenState(nextOpen: boolean) {
    if (nextOpen) {
      updatePanelPosition();
      const idx = Math.max(0, options.findIndex((o) => o.value === currentValue));
      setActiveIndex(idx);
      onPreviewChange?.(currentValue);
    } else {
      setQuery("");
      onPreviewChange?.(null);
    }
    setIsOpen(nextOpen);
    onOpenChange?.(nextOpen);
  }

  function commitSelection(nextValue: string) {
    if (value === undefined) setInternalValue(nextValue);
    onValueChange?.(nextValue);
    setOpenState(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!isOpen) return;
    updatePanelPosition();
    if (showSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
    }
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      updatePanelPosition();
    };
    const onResize = () => updatePanelPosition();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [isOpen, showSearch]);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      const parentLabel = triggerRef.current?.closest("label");
      if (
        rootRef.current?.contains(target) ||
        panelRef.current?.contains(target) ||
        parentLabel?.contains(target)
      ) {
        return;
      }
      setOpenState(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLElement>, fromInput: boolean) {
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      setOpenState(false);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen && !disabled) {
        setOpenState(true);
      } else if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === "ArrowUp" && isOpen) {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === "Enter" && isOpen) {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) commitSelection(target.value);
    } else if (!fromInput && e.key === " " && isOpen) {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) commitSelection(target.value);
    }
  }

  const panelNode = isOpen ? (
    <div
      ref={panelRef}
      role="listbox"
      aria-label={label}
      style={panelStyle}
      className="monitoring-options monitoring-options-panel monitoring-options-panel--portal"
    >
      {showSearch && (
        <div className="monitoring-search">
          <input
            ref={searchInputRef}
            type="text"
            className="monitoring-search-input"
            placeholder={searchPlaceholder}
            aria-label={`Cari ${label}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => handleKeyDown(e, true)}
          />
          {query && (
            <button
              type="button"
              className="monitoring-search-clear"
              aria-label="Hapus pencarian"
              onClick={() => {
                setQuery("");
                searchInputRef.current?.focus({ preventScroll: true });
              }}
            >
              ×
            </button>
          )}
        </div>
      )}

      <div className="monitoring-options-list">
        {filteredOptions.length > 0 ? (
          filteredOptions.map((option, idx) => {
            const isSelected = option.value === currentValue;
            const isActive = idx === activeIndex;
            return (
              <button
                key={option.value || "__empty__"}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`monitoring-option-item${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
                onMouseEnter={() => {
                  setActiveIndex(idx);
                  onPreviewChange?.(option.value);
                }}
                onClick={() => commitSelection(option.value)}
              >
                <span className="monitoring-option-label">{option.label}</span>
                {isSelected && <Check size={14} className="monitoring-option-check" aria-hidden="true" />}
              </button>
            );
          })
        ) : (
          <div className="monitoring-search-empty" role="status">
            Tidak ditemukan
          </div>
        )}
      </div>
      {footerAction && (
        <div className="monitoring-search-footer">
          <button
            type="button"
            className="monitoring-search-footer-btn"
            onClick={() => {
              setOpenState(false);
              footerAction.onClick();
            }}
          >
            {footerAction.label}
          </button>
        </div>
      )}
    </div>
  ) : null;

  return (
    <div ref={rootRef} className="monitoring-select-root">
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={className ? `monitoring-select ${className}` : "monitoring-select"}
        onClick={() => {
          if (!disabled) setOpenState(!isOpen);
        }}
        onKeyDown={(e) => handleKeyDown(e, false)}
      >
        <span className="monitoring-select-value">
          {selectedOption ? selectedOption.label : label}
        </span>
        <ChevronDown
          size={15}
          className={`monitoring-select-chevron${isOpen ? " is-open" : ""}`}
          aria-hidden="true"
        />
      </button>
      {panelNode && typeof document !== "undefined" ? createPortal(panelNode, document.body) : null}
    </div>
  );
}
