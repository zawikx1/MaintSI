import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60",
  {
    variants: {
      variant: {
        default: "bg-navy text-white hover:bg-[#243958]",
        ghost: "bg-white text-navy hover:bg-slate-100",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Button({ className, variant, asChild, ...props }:
  ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return <Component data-slot="button" className={twMerge(buttonVariants({ variant, className }))} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section data-slot="card" className={twMerge(clsx(
    "rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-7",
    className,
  ))} {...props} />;
}
