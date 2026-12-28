#!/usr/bin/env bash
# A toy loop. It has no agent in it and costs nothing. Run it: bash toy-loop.sh
# Stop it from a second terminal: touch STOP       Before you run it again: mv STOP STOP.off
MAX_ATTEMPTS=5                                # brake 1: never more than 5 tries
LOG=artifacts/T3/T3-21-loop.log               # keep the same lines in a file
mkdir -p artifacts/T3
attempt=1                                     # start counting at 1
while [ "$attempt" -le "$MAX_ATTEMPTS" ]; do  # go round while there are tries left
  if [ -f STOP ]; then                        # brake 2: is there a file called STOP?
    echo "STOP file found. Halted before attempt $attempt." | tee -a "$LOG"
    exit 3                                    # 3 means "halted, not finished". Only 0 means finished.
  fi
  echo "Attempt $attempt of $MAX_ATTEMPTS" | tee -a "$LOG"
  sleep 3                                     # pretend to work for 3 seconds
  attempt=$((attempt + 1))                    # count up, or the loop never ends
done
echo "No tries left. The work is not finished." | tee -a "$LOG"
exit 3                                        # so do not say 0 here either
