const db = require("../db");

const sampleRecords = [
  {
    bank_account_number: '1234567890',
    value_date: '2024-01-15',
    transaction_type: 'Credit',
    amount: 50000.00,
    additional_description: 'Customer payment received',
    bank_ref_number: 'REF001234'
  },
  {
    bank_account_number: '1234567890',
    value_date: '2024-01-16',
    transaction_type: 'Debit',
    amount: 15000.00,
    additional_description: 'Supplier payment',
    bank_ref_number: 'REF001235'
  },
  {
    bank_account_number: '9876543210',
    value_date: '2024-01-17',
    transaction_type: 'Credit',
    amount: 75000.00,
    additional_description: 'Invoice settlement',
    bank_ref_number: 'REF001236'
  },
  {
    bank_account_number: '9876543210',
    value_date: '2024-01-18',
    transaction_type: 'Debit',
    amount: 25000.00,
    additional_description: 'Utility payment',
    bank_ref_number: 'REF001237'
  },
  {
    bank_account_number: '5555666677',
    value_date: '2024-01-19',
    transaction_type: 'Credit',
    amount: 100000.00,
    additional_description: 'Sales revenue',
    bank_ref_number: 'REF001238'
  }
];

async function insertSampleData() {
  try {
    const insertQuery = `
      INSERT INTO rossari.mt940 (
        bank_account_number,
        value_date,
        transaction_type,
        amount,
        additional_description,
        bank_ref_number
      ) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
    `;

    const insertedIds = [];
    for (const record of sampleRecords) {
      const result = await db.query(insertQuery, [
        record.bank_account_number,
        record.value_date,
        record.transaction_type,
        record.amount,
        record.additional_description,
        record.bank_ref_number
      ]);
      insertedIds.push(result.rows[0].id);
      console.log(`Inserted record with ID: ${result.rows[0].id}`);
    }

    console.log(`\n✓ Successfully inserted ${sampleRecords.length} sample records`);
    console.log('IDs:', insertedIds);
    process.exit(0);
  } catch (err) {
    console.error('Error inserting sample records:', err);
    process.exit(1);
  }
}

insertSampleData();
