#!/usr/bin/env node
/**
 * Deploy integrated PredictionMarket + CrowdSignal contract
 * Usage: node scripts/deploy_integrated.mjs --crowd-signal <ADDRESS> --prediction-market <ADDRESS>
 */

import { Command } from 'commander';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const program = new Command();

program
  .name('deploy_integrated')
  .description('Deploy integrated PredictionMarket + CrowdSignal wrapper')
  .requiredOption('--crowd-signal <address>', 'CrowdSignalRegistry contract address')
  .requiredOption('--prediction-market <address>', 'PredictionMarket template contract address')
  .option('--rpc <url>', 'GenLayer RPC URL', 'https://rpc.genlayer.com')
  .option('--private-key <key>', 'Deployer private key (or set GENLAYER_PRIVATE_KEY env)')
  .parse();

const options = program.opts();

async function deploy() {
  const crowdSignalAddress = options.crowdSignal;
  const predictionMarketAddress = options.predictionMarket;
  const rpcUrl = options.rpc;
  const privateKey = options.privateKey || process.env.GENLAYER_PRIVATE_KEY;
  
  if (!privateKey) {
    console.error('Error: Private key required (--private-key or GENLAYER_PRIVATE_KEY env)');
    process.exit(1);
  }
  
  // Read the integrated contract
  const contractPath = resolve(__dirname, '../contracts/prediction_market_integrated.py');
  const contractCode = readFileSync(contractPath, 'utf-8');
  
  // Deploy via GenLayer RPC
  const deployTx = {
    jsonrpc: '2.0',
    id: 1,
    method: 'gl_deployContract',
    params: {
      code: contractCode,
      constructor_args: [crowdSignalAddress],
      private_key: privateKey,
    },
  };
  
  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(deployTx),
    });
    
    const result = await response.json();
    
    if (result.error) {
      console.error('Deployment failed:', result.error);
      process.exit(1);
    }
    
    const contractAddress = result.result.address;
    const txHash = result.result.tx_hash;
    
    console.log('✅ Integrated contract deployed!');
    console.log(`   Address: ${contractAddress}`);
    console.log(`   TX Hash: ${txHash}`);
    console.log(`   CrowdSignal: ${crowdSignalAddress}`);
    console.log(`   PredictionMarket: ${predictionMarketAddress}`);
    console.log('');
    console.log('Next steps:');
    console.log(`1. Call set_prediction_market("${predictionMarketAddress}") on the integrated contract`);
    console.log('2. Update .env with INTEGRATED_CONTRACT_ADDRESS=' + contractAddress);
    
  } catch (error) {
    console.error('Deployment error:', error);
    process.exit(1);
  }
}

deploy();