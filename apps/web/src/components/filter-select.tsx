'use client';

import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';

type Option = { value: string; label: string };
export function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const name = useId();
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="filter-trigger" aria-label={label}>
        <span>{options.find((option) => option.value === value)?.label}</span>
        <ChevronDown size={17} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="filter-options"
          sideOffset={7}
          align="start"
          collisionPadding={12}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(name + value)?.focus();
          }}
        >
          <div role="radiogroup" aria-label={label}>
            {options.map((option) => (
              <label
                className="filter-option"
                key={option.value}
                data-selected={value === option.value}
              >
                <input
                  id={name + option.value}
                  type="radio"
                  name={name}
                  value={option.value}
                  checked={value === option.value}
                  onChange={() => onChange(option.value)}
                  onClick={() => setOpen(false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onChange(option.value);
                      setOpen(false);
                    }
                  }}
                />
                <span>{option.label}</span>
                {value === option.value && <Check size={16} aria-hidden="true" />}
              </label>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
