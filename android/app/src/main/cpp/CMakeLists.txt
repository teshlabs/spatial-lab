cmake_minimum_required(VERSION 3.22.1)
project(spatial_app CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(engine ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../engine)

find_package(oboe REQUIRED CONFIG)

add_library(spatial SHARED jni.cpp ${engine}/engine.cpp ${engine}/native/host.cpp)
# The engine is written for the optimiser to vectorise, and playback needs it in every build.
target_compile_options(spatial PRIVATE -O3 -Wall -Wextra)
target_link_libraries(spatial oboe::oboe)
# Pages of 16 KB, which newer phones use.
target_link_options(spatial PRIVATE -Wl,-z,max-page-size=16384)
