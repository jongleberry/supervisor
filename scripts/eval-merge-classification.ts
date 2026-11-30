import './src-hooks.ts'

const { main } = await import('./merge-classification/main.js')
process.exitCode = await main(process.argv.slice(2), (text) => process.stdout.write(text))
