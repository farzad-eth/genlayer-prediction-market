// Deployment script for GenLayer Prediction Market contract
// Deploys to GenLayer network and saves contract address

import { GenLayerClient } from 'genlayer-js';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const RPC_URL = process.env.GENLAYER_RPC_URL || 'https://rpc.genlayer.com';
const PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;

async function deploy() {
  if (!PRIVATE_KEY) {
    throw new Error('DEPLOYER_PRIVATE_KEY environment variable required');
  }

  const client = new GenLayerClient({
    rpcUrl: RPC_URL,
    privateKey: PRIVATE_KEY,
  });

  // Read contract source
  const contractSource = readFileSync(
    join(__dirname, '../contracts/prediction_market.py'),
    'utf-8'
  );

  console.log('Deploying PredictionMarket contract...');

  // Deploy contract
  const deployment = await client.deployContract({
    code: contractSource,
    constructorArgs: [],
    waitForReceipt: true,
  });

  const contractAddress = deployment.contractAddress;
  console.log(`Contract deployed at: ${contractAddress}`);
  console.log(`Transaction hash: ${deployment.receipt.transactionHash}`);
  console.log(`Block number: ${deployment.receipt.blockNumber}`);
  console.log(`Gas used: ${deployment.receipt.gasUsed}`);

  // Save deployment info
  const deploymentInfo = {
    contractAddress,
    transactionHash: deployment.receipt.transactionHash,
    blockNumber: deployment.receipt.blockNumber,
    gasUsed: deployment.receipt.gasUsed.toString(),
    deployedAt: new Date().toISOString(),
    network: RPC_URL,
  };

  const outputPath = join(__dirname, '../deployment-info.json');
  writeFileSync(outputPath, JSON.stringify(deploymentInfo, null, 2));
  console.log(`Deployment info saved to: ${outputPath}`);

  // Also save to frontend expected location
  const frontendPath = join(__dirname, '../frontend/src/contract-address.json');
  writeFileSync(frontendPath, JSON.stringify({ address: contractAddress }, null, 2));
  console.log(`Frontend contract address saved to: ${frontendPath}`);

  return deploymentInfo;
}

deploy()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Deployment failed:', error);
    process.exit(1);
  });