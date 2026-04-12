/** @type {import('rolldown').Config} */
module.exports = {
	input: "src/index.ts",
	treeshake: true,
	output: [
		{
			dir: "dist",
			format: "cjs",
			entryFileNames: "[name].js",
			sourcemap: true,
		},
		{
			dir: "dist",
			format: "esm",
			entryFileNames: "[name].mjs",
			sourcemap: true,
		},
	],
	platform: "node",
	external: [
		"@eav/core",
		// Angular packages should be peer dependencies
		"@angular/core",
		"@angular/common",
		"@angular/forms",
		"@angular/platform-browser",
		// RxJS is a peer dependency of Angular
		"rxjs",
		"rxjs/operators",
	],
	target: "es2022",
};
