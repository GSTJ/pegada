export const labelText = (
  value: number,
  max: number,
  formatValue?: (value: number) => string,
) => {
  if (value >= max) return "∞";

  return formatValue ? formatValue(value) : String(value);
};
