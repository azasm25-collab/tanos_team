import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const variants = cva("button", {
  variants: { variant: { solid: "button-primary", outline: "button-secondary", ghost: "button-ghost" } },
  defaultVariants: { variant: "outline" },
});

export function buttonClass(variant?: VariantProps<typeof variants>["variant"]) {
  return variants({ variant });
}

export function Button({ className, variant, type = "button", ...props }: React.ComponentProps<"button"> & VariantProps<typeof variants>) {
  return <button type={type} className={twMerge(clsx(variants({ variant }), className))} {...props} />;
}
