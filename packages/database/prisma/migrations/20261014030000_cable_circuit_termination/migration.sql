-- NetBox CircuitTermination is a CabledObjectModel: a cable can land on either side of a circuit.
ALTER TYPE "CableTerminationType" ADD VALUE IF NOT EXISTS 'CIRCUIT_TERMINATION';
