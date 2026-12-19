import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  experimental: {
    // The built-in Babel loader only kicks in when a Babel config file exists.
    // We configure babel-loader ourselves below, scoped to 'use gpu' files,
    // so SWC keeps compiling everything else.
    turbopackUseBuiltinBabel: true,
  },
  turbopack: {
    rules: {
      // Run TypeGPU's Babel plugin on our own TypeScript files that contain
      // 'use gpu' functions, so they can be compiled to WGSL at runtime.
      "*.ts": {
        condition: {
          all: [{ not: "foreign" }, { content: /["']use gpu["']/ }],
        },
        loaders: [
          {
            loader: "babel-loader",
            options: {
              babelrc: false,
              configFile: false,
              presets: ["@babel/preset-typescript"],
              plugins: ["unplugin-typegpu/babel"],
            },
          },
        ],
        as: "*.js",
      },
    },
  },
};

export default nextConfig;
