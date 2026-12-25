/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        obsidian: '#09090B',
        surface: '#111114',
        elevated: '#18181D',
        hairline: '#27272F',
        kannaPurple: '#7C3AED',
        kannaViolet: '#A78BFA',
        kannaBlue: '#3B82F6',
        kannaSky: '#60A5FA',
      },
    },
  },
  plugins: [],
};
