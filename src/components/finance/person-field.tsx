"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { WorkspaceMember } from "@/lib/types";

const OTHER = "__other";

export type PersonValue = { memberId?: string; name?: string };

/**
 * Picks who put money in or paid for something: anyone with access to the
 * company, or "Someone else" with a typed name (an outside investor, a
 * founder who hasn't joined the app yet).
 */
export function PersonField({
  label,
  people,
  value,
  onChange,
}: {
  label: string;
  people: WorkspaceMember[];
  value: PersonValue;
  onChange: (v: PersonValue) => void;
}) {
  const selected = value.memberId ?? OTHER;
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select
        value={selected}
        onValueChange={(v) => onChange(v && v !== OTHER ? { memberId: v } : { name: value.name ?? "" })}
      >
        <SelectTrigger className="w-full">
          <SelectValue>
            {(v: string) => (v === OTHER ? "Someone else" : (people.find((p) => p.id === v)?.displayName ?? "Select"))}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {people.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.displayName}
            </SelectItem>
          ))}
          <SelectItem value={OTHER}>Someone else…</SelectItem>
        </SelectContent>
      </Select>
      {selected === OTHER && (
        <Input
          placeholder="Their name"
          value={value.name ?? ""}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label={`${label} name`}
        />
      )}
    </div>
  );
}
