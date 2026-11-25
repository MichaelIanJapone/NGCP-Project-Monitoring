import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

type ButtonProps = ComponentProps<"button"> & { asChild?: boolean };

export function Button({
  asChild = false,
  className,
  type = "button",
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      {...(asChild ? {} : { type })}
      className={cn(
        "ui-button inline-flex items-center justify-center gap-2 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
