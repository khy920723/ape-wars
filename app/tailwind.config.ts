import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        cream: '#FDF6E3',
        parchment: '#FFF9E8',
        sand: '#F1E3C3',
        navy: '#1B243B',
        'navy-soft': '#2B3858',
        gold: '#F5C542',
        'gold-deep': '#B8860B',
        'gold-light': '#FFE79A',
        ink: '#2A2318',
        up: '#E53935',
        down: '#1E88E5',
        shadow: '#3A2C18',
        muted: '#5A4A35',
      },
      fontFamily: {
        pixel: ['Galmuri11', 'Galmuri14', 'DungGeunMo', 'monospace'],
        display: ['Galmuri11', 'Galmuri14', 'monospace'],
      },
      boxShadow: {
        pixel: '0 4px 0 0 #7A5A18',
        'pixel-lg': '0 6px 0 0 #3A2C18',
        panel: '0 0 0 3px #3A2C18, 0 0 0 6px #F5C542, 0 6px 0 0 rgba(58,44,24,0.35)',
      },
      keyframes: {
        shake: {
          '0%, 100%': { transform: 'translate(0,0)' },
          '10%': { transform: 'translate(-10px, 4px)' },
          '20%': { transform: 'translate(10px, -4px)' },
          '30%': { transform: 'translate(-8px, -6px)' },
          '40%': { transform: 'translate(8px, 6px)' },
          '50%': { transform: 'translate(-6px, 2px)' },
          '60%': { transform: 'translate(6px, -2px)' },
          '70%': { transform: 'translate(-4px, 4px)' },
          '80%': { transform: 'translate(4px, -4px)' },
          '90%': { transform: 'translate(-2px, 2px)' },
        },
        slam: {
          '0%': { transform: 'scale(3) rotate(-12deg)', opacity: '0' },
          '55%': { transform: 'scale(0.9) rotate(2deg)', opacity: '1' },
          '70%': { transform: 'scale(1.12) rotate(-2deg)' },
          '100%': { transform: 'scale(1) rotate(0deg)', opacity: '1' },
        },
        pop: {
          '0%': { transform: 'scale(0.2)', opacity: '0' },
          '70%': { transform: 'scale(1.15)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-140px)' },
          '60%': { transform: 'translateY(12px)' },
          '80%': { transform: 'translateY(-6px)' },
          '100%': { transform: 'translateY(0)' },
        },
        crystal: {
          '0%': { transform: 'scale(0) rotate(45deg)', opacity: '0' },
          '70%': { transform: 'scale(1.15) rotate(45deg)', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(45deg)', opacity: '1' },
        },
        coinFly: {
          '0%': { transform: 'translate(0,0) scale(1)', opacity: '1' },
          '100%': { transform: 'translate(var(--dx), var(--dy)) rotate(720deg) scale(0.6)', opacity: '0' },
        },
        scanBeam: {
          '0%': { transform: 'translateX(-120%)' },
          '100%': { transform: 'translateX(120%)' },
        },
        shieldExpand: {
          '0%': { transform: 'scale(0.1)', opacity: '0' },
          '65%': { transform: 'scale(1.15)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        ringPulse: {
          '0%': { transform: 'scale(0.4)', opacity: '0.9' },
          '100%': { transform: 'scale(1.9)', opacity: '0' },
        },
        blink: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.25' },
        },
        floaty: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
      },
      animation: {
        shake: 'shake 0.55s steps(12) both',
        slam: 'slam 0.45s steps(10) both',
        pop: 'pop 0.35s steps(8) both',
        slideDown: 'slideDown 0.55s steps(9) both',
        crystal: 'crystal 0.45s steps(7) both',
        coinFly: 'coinFly 1.1s steps(12) forwards',
        scanBeam: 'scanBeam 1.1s linear infinite',
        shieldExpand: 'shieldExpand 0.5s steps(8) both',
        ringPulse: 'ringPulse 1s steps(10) infinite',
        blink: 'blink 0.8s steps(2) infinite',
        floaty: 'floaty 1.6s steps(4) infinite',
      },
    },
  },
  plugins: [],
};

export default config;
