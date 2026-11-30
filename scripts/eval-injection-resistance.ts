import './src-hooks.ts'

const { main } = await import('./injection-resistance/main.js')
process.exitCode = await main(process.argv.slice(2), (text) => process.stdout.write(text))
