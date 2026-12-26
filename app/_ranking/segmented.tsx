import { useId } from "react";
import "./segmented.css";

/** One choice out of a few, shown side by side; `legendHidden` keeps the group's name for assistive technology only. */
export function Segmented<V extends string>(props: {
  legend: string;
  legendHidden?: boolean;
  name: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const groupId = useId();
  return (
    <fieldset className="control">
      <legend className={props.legendHidden ? "sr-only" : "control-label"}>
        {props.legend}
      </legend>
      <div className="segmented">
        {props.options.map((option) => (
          <label key={option.value} className="segment">
            <input
              type="radio"
              name={`${groupId}-${props.name}`}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
