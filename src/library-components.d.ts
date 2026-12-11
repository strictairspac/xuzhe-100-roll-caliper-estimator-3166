import type { DefineComponent } from 'vue'
declare module 'vue' {
  export interface GlobalComponents {
    AppButton: DefineComponent<{ primary?: boolean; type?: 'button' | 'submit'; disabled?: boolean }>
    StatusPill: DefineComponent<{ tone?: 'good' | 'warn' | 'neutral' }>
  }
}
export {}
