#!/bin/bash
# Sets up like a person does: when the setup names commands to run first, they are run and the setup starts again.
for i in 1 2 3 4; do
  ./install.sh 2>&1 | tee setup.log
  [ "${PIPESTATUS[0]}" = 0 ] && exit 0
  grep -E '^  sudo ' setup.log > first.sh || exit 1
  echo "--- run what it says"; bash -ex first.sh || exit 1
done
exit 1
