# Contributing to Luffa Agent DID Framework

Thank you for your interest in contributing! This project is part of the Luffa Web3×AI ecosystem.

## Development Setup

```bash
git clone https://github.com/CptM111/luffa-agent-did-framework.git
cd luffa-agent-did-framework
npm install
cp .env.example .env
# Edit .env with your credentials
```

## Running Tests

```bash
# All tests run in dry-run mode — no credentials needed
npm test
```

## Code Style

- TypeScript with strict mode enabled
- All public methods must have JSDoc comments
- Tests required for all new functionality

## Pull Request Process

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature`
3. Write tests for your changes
4. Ensure all tests pass: `npm test`
5. Submit a Pull Request with a clear description

## Reporting Issues

Please use GitHub Issues to report bugs or request features.
Include the Node.js version, OS, and a minimal reproduction case.
